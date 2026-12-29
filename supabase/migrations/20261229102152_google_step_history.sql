begin;

create function dawnstride_private.google_window_steps(member uuid, first_day date, last_day date)
returns bigint language sql stable set search_path = '' as $$
  select sum(coalesce(morning,0) + coalesce(night,0))
  from dawnstride_private.google_daily_steps
  where user_id = member and activity_date between first_day and last_day
    and (morning is not null or night is not null);
$$;
revoke all on function dawnstride_private.google_window_steps(uuid,date,date)
  from public, anon, authenticated, service_role;

create or replace function dawnstride_private.google_sync(action text, member uuid, input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  connection dawnstride_private.google_connections;
  moment timestamptz;
  today date;
  earliest date;
  last_boundary timestamptz;
  health_result text;
  retry_seconds integer;
  cycle_steps bigint;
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
    -- Empty days have no row. A retry replaces the same dates rather than adding steps.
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
    select dawnstride_private.google_window_steps(member, start_date, least(end_date, today))
      into cycle_steps from dawnstride_private.cycles where user_id = member
      order by start_date desc limit 1;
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
  return jsonb_build_object('status',health_result,'retryAt',moment,'cycleWindowSteps',cycle_steps);
end $$;

create or replace function dawnstride_private.google_status(snapshot jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  member uuid := dawnstride_private.member_id();
  today date := (snapshot->>'localDate')::date;
  allowed boolean;
  connection dawnstride_private.google_connections;
  daily jsonb;
  history jsonb := '[]'::jsonb;
  cycle_steps bigint;
begin
  select exists (select 1 from dawnstride_private.google_beta where user_id = member) into allowed;
  select * into connection from dawnstride_private.google_connections where user_id = member;
  if allowed and connection.user_id is not null then
    select coalesce(jsonb_agg(jsonb_build_object('date',activity_date,'total',total,'morning',morning,'night',night,
        'qualifying',case when morning is not null or night is not null then coalesce(morning,0) + coalesce(night,0) end)
        order by activity_date desc), '[]'::jsonb) into history
      from (select activity_date,total,morning,night from dawnstride_private.google_daily_steps
        where user_id = member and activity_date <= today order by activity_date desc limit 30) recent;
    if history->0->'date' = to_jsonb(today) then
      daily := (history->0) - 'date';
    end if;
    cycle_steps := dawnstride_private.google_window_steps(member, (snapshot#>>'{cycle,startDate}')::date,
      least((snapshot#>>'{cycle,endDate}')::date, today));
  end if;
  return jsonb_build_object('allowed',allowed,'hasConnection',connection.user_id is not null,
    'status',case when allowed then coalesce(connection.state,'disconnected') else 'unavailable' end,
    'lastSync',connection.last_sync,'result',connection.sync_result,'retryAt',connection.retry_at,
    'daily',daily,'cycleWindowSteps',cycle_steps,'history',history);
end $$;

commit;
