begin;

update dawnstride_private.reward_versions set claims_enabled = false where claims_enabled;
alter table dawnstride_private.reward_versions add constraint dawnstride_claims_paused
  check (not claims_enabled);

create table dawnstride_private.google_beta (
  user_id uuid primary key references auth.users on delete cascade
);
create table dawnstride_private.google_flows (
  user_id uuid primary key references auth.users on delete cascade,
  state_hash text not null unique,
  proof_hash text not null,
  verifier text not null,
  expires_at timestamptz not null,
  callback_result text check (callback_result in ('received','denied')),
  code text,
  completion uuid
);
create table dawnstride_private.google_connections (
  user_id uuid primary key references auth.users on delete cascade,
  account_key text not null unique,
  credential text,
  state text not null check (state in ('connected','reconnect','unlinked')),
  last_sync timestamptz,
  sync_result text check (sync_result in ('synced','no_data','error','rate_limited')),
  retry_at timestamptz,
  lease uuid,
  first_day date,
  last_day date,
  check ((state = 'connected') = (credential is not null))
);
create table dawnstride_private.google_daily_steps (
  user_id uuid not null references dawnstride_private.google_connections on delete cascade,
  activity_date date not null,
  total integer not null check (total >= 0),
  morning integer check (morning >= 0),
  night integer check (night >= 0),
  primary key (user_id, activity_date),
  check (coalesce(morning,0)::bigint + coalesce(night,0) <= total)
);

alter table dawnstride_private.google_beta enable row level security;
alter table dawnstride_private.google_flows enable row level security;
alter table dawnstride_private.google_connections enable row level security;
alter table dawnstride_private.google_daily_steps enable row level security;
revoke all on dawnstride_private.google_beta, dawnstride_private.google_flows,
  dawnstride_private.google_connections, dawnstride_private.google_daily_steps
  from public, anon, authenticated, service_role;

-- Service-only OAuth handoff. A Google callback consumes state once. A separate
-- completion requires the original tab's proof and an authenticated member.
create function dawnstride_private.google_oauth(action text, member uuid, input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  moment timestamptz := clock_timestamp();
  flow dawnstride_private.google_flows;
  cleared text;
  old_account text;
begin
  if action = 'capture' then
    update dawnstride_private.google_flows set callback_result = input->>'result', code = input->>'code'
      where state_hash = input->>'stateHash' and expires_at > moment
        and callback_result is null
        and exists (select 1 from dawnstride_private.google_beta where user_id = google_flows.user_id);
    return jsonb_build_object('ok', found);
  end if;

  if member is null then return jsonb_build_object('status','forbidden'); end if;
  perform dawnstride_private.lock_member(member);
  moment := clock_timestamp();
  if not exists (select 1 from dawnstride_private.google_beta where user_id = member) then
    return jsonb_build_object('status','forbidden');
  end if;

  if action = 'start' then
    delete from dawnstride_private.google_flows where expires_at <= moment;
    insert into dawnstride_private.google_flows (user_id,state_hash,proof_hash,verifier,expires_at)
    values (member,input->>'stateHash',input->>'proofHash',input->>'verifier',moment + interval '10 minutes')
    on conflict (user_id) do update set state_hash = excluded.state_hash, proof_hash = excluded.proof_hash,
      verifier = excluded.verifier, expires_at = excluded.expires_at,
      callback_result = null, code = null, completion = null;
    return jsonb_build_object('status','started');
  end if;

  select * into flow from dawnstride_private.google_flows where user_id = member and expires_at > moment;
  if not found then return jsonb_build_object('status','expired'); end if;
  if action = 'claim' then
    if flow.proof_hash is distinct from (input->>'proofHash') or flow.callback_result is null
      or flow.completion is not null then return jsonb_build_object('status','expired'); end if;
    update dawnstride_private.google_flows set completion = gen_random_uuid(), code = null, verifier = ''
      where user_id = member returning completion into flow.completion;
    return jsonb_build_object('status',flow.callback_result,'completion',flow.completion,
      'stateHash',flow.state_hash,'code',flow.code,'verifier',flow.verifier);
  end if;

  if flow.completion is null or flow.completion::text is distinct from (input->>'completion') then
    return jsonb_build_object('status','expired');
  end if;
  delete from dawnstride_private.google_flows where user_id = member;
  if action <> 'link' then return jsonb_build_object('status','finished'); end if;

  -- Serialize attempts to claim the same provider account, even across members.
  perform pg_advisory_xact_lock(hashtextextended(input->>'accountKey', 17404));
  if exists (select 1 from dawnstride_private.google_connections
    where account_key = input->>'accountKey' and user_id <> member) then
    return jsonb_build_object('status','already_linked');
  end if;
  select account_key, credential into old_account, cleared
    from dawnstride_private.google_connections where user_id = member;
  if old_account is distinct from (input->>'accountKey') then
    delete from dawnstride_private.google_connections where user_id = member;
  else
    cleared := null;
  end if;
  insert into dawnstride_private.google_connections (user_id,account_key,credential,state)
    values (member,input->>'accountKey',input->>'credential','connected')
    on conflict (user_id) do update set credential = excluded.credential, state = 'connected',
      lease = null, retry_at = null, sync_result = null;
  return jsonb_build_object('status','connected','removedCredential',cleared);
end $$;

create function dawnstride_private.google_sync(action text, member uuid, input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  connection dawnstride_private.google_connections;
  moment timestamptz;
  today date;
  earliest date;
  last_boundary timestamptz;
  health_result text;
  retry_seconds integer;
begin
  if member is null then return jsonb_build_object('status','forbidden'); end if;
  perform dawnstride_private.lock_member(member);
  moment := clock_timestamp();
  today := dawnstride_private.ist_date(moment);
  select * into connection from dawnstride_private.google_connections where user_id = member;

  -- Deletion remains available after the member leaves the beta.
  if action = 'disconnect' then
    delete from dawnstride_private.google_flows where user_id = member;
    delete from dawnstride_private.google_connections where user_id = member;
    return jsonb_build_object('status','disconnected','credential',connection.credential);
  end if;
  if not exists (select 1 from dawnstride_private.google_beta where user_id = member) then
    return jsonb_build_object('status','forbidden');
  end if;
  if connection.user_id is null or connection.state <> 'connected' then
    return jsonb_build_object('status',coalesce(connection.state,'disconnected'));
  end if;

  if action = 'begin' then
    if connection.retry_at > moment then
      return jsonb_build_object('status','rate_limited','retryAt',connection.retry_at);
    end if;
    perform dawnstride_private.settle(member,moment);
    select greatest(today - 29, coalesce(min(start_date), today)) into earliest
      from dawnstride_private.cycles where user_id = member and start_date <= today and settled_at is null;
    select day_start + (floor(extract(epoch from (moment - day_start))/1800)::integer * interval '30 minutes')
      into last_boundary from dawnstride_private.step_windows(today);
    update dawnstride_private.google_connections set lease = gen_random_uuid(), first_day = earliest,
      last_day = today, retry_at = moment + interval '1 minute' where user_id = member
      returning lease into connection.lease;
    return jsonb_build_object('status','ready','lease',connection.lease,'credential',connection.credential,
      'start',to_char(timezone('UTC',dawnstride_private.ist_at(earliest,time '00:00')),'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'end',to_char(timezone('UTC',last_boundary),'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
  end if;

  if connection.lease is null or connection.lease::text is distinct from (input->>'lease') then
    return jsonb_build_object('status','superseded');
  end if;
  if action = 'rotate' then
    update dawnstride_private.google_connections set credential = input->>'credential' where user_id = member;
    return jsonb_build_object('status','ready');
  end if;

  health_result := input->>'status';
  if action <> 'complete' or health_result is null or health_result not in (
    'synced','no_data','reconnect','unlinked','rate_limited','error'
  ) then raise exception 'Invalid Google Health operation' using errcode = '22023'; end if;

  if health_result in ('synced','no_data') then
    perform dawnstride_private.settle(member,moment);
    -- A complete API read replaces the provisional snapshots in the range.
    -- Empty days have no row. The verified ledger takes precedence per date.
    delete from dawnstride_private.google_daily_steps g where user_id = member
      and activity_date between connection.first_day and connection.last_day and (
        g.activity_date = connection.last_day or exists (
          select 1 from dawnstride_private.cycles where user_id = member and settled_at is null
            and g.activity_date between start_date and end_date
        )
      );
    insert into dawnstride_private.google_daily_steps (user_id,activity_date,total,morning,night)
    select member,d.day,d.total,d.morning,d.night
      from jsonb_to_recordset(input->'days') as d(day date,total integer,morning integer,night integer)
      where d.day between connection.first_day and connection.last_day and (
        d.day = connection.last_day or exists (
          select 1 from dawnstride_private.cycles where user_id = member and settled_at is null
            and d.day between start_date and end_date
        )
      );
    update dawnstride_private.google_connections set last_sync = moment where user_id = member;
  end if;
  retry_seconds := case when health_result = 'rate_limited'
    then greatest(60,least(86400,coalesce((input->>'retrySeconds')::integer,60))) else 60 end;
  update dawnstride_private.google_connections set
    state = case when health_result in ('reconnect','unlinked') then health_result else 'connected' end,
    credential = case when health_result in ('reconnect','unlinked') then null else credential end,
    sync_result = case when health_result in ('reconnect','unlinked') then null else health_result end,
    retry_at = greatest(retry_at,moment + (retry_seconds * interval '1 second')),
    lease = null
    where user_id = member returning retry_at into moment;
  return jsonb_build_object('status',health_result,'retryAt',moment);
end $$;

create function dawnstride_private.google_status(snapshot jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  member uuid := dawnstride_private.member_id();
  allowed boolean;
  connection dawnstride_private.google_connections;
  daily jsonb;
  cycle_steps bigint;
begin
  select exists (select 1 from dawnstride_private.google_beta where user_id = member) into allowed;
  select * into connection from dawnstride_private.google_connections where user_id = member;
  if allowed then
    if snapshot->>'daily' is null then
      select jsonb_build_object('total',total,'morning',morning,'night',night,
        'qualifying',case when morning is not null or night is not null then coalesce(morning,0) + coalesce(night,0) end)
        into daily from dawnstride_private.google_daily_steps where user_id = member
        and activity_date = (snapshot->>'localDate')::date;
    end if;
    select sum(coalesce(g.morning,0)::bigint + coalesce(g.night,0)) into cycle_steps
      from dawnstride_private.google_daily_steps g
      where g.user_id = member and g.activity_date between (snapshot#>>'{cycle,startDate}')::date
        and (snapshot#>>'{cycle,endDate}')::date and (g.morning is not null or g.night is not null)
        and not exists (select 1 from dawnstride_private.daily_steps d
          where d.user_id = member and d.activity_date = g.activity_date);
  end if;
  return jsonb_build_object('allowed',allowed,'hasConnection',connection.user_id is not null,
    'status',case when allowed then coalesce(connection.state,'disconnected') else 'unavailable' end,
    'lastSync',connection.last_sync,'result',connection.sync_result,'retryAt',connection.retry_at,
    'daily',daily,'cycleWindowSteps',cycle_steps);
end $$;

create or replace function public.dawnstride_challenge(p_cycle_id uuid default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare snapshot jsonb := dawnstride_private.dashboard(p_cycle_id);
begin
  return snapshot || jsonb_build_object('googleHealth',dawnstride_private.google_status(snapshot));
end $$;

create function public.dawnstride_google_oauth(p_action text, p_member uuid, p_input jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select dawnstride_private.google_oauth(p_action,p_member,p_input);
$$;
create function public.dawnstride_google_sync(p_action text, p_member uuid, p_input jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select dawnstride_private.google_sync(p_action,p_member,p_input);
$$;
revoke all on function public.dawnstride_google_oauth(text,uuid,jsonb), public.dawnstride_google_sync(text,uuid,jsonb),
  dawnstride_private.google_oauth(text,uuid,jsonb), dawnstride_private.google_sync(text,uuid,jsonb),
  dawnstride_private.google_status(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.dawnstride_google_oauth(text,uuid,jsonb), public.dawnstride_google_sync(text,uuid,jsonb),
  dawnstride_private.google_oauth(text,uuid,jsonb), dawnstride_private.google_sync(text,uuid,jsonb) to service_role;
grant execute on function dawnstride_private.google_status(jsonb) to authenticated;

commit;
