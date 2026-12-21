begin;

-- Keep privileged implementations and progress tables outside the exposed Data API schemas.
create schema dawnstride_private;
revoke all on schema dawnstride_private from public;
grant usage on schema dawnstride_private to authenticated, service_role;

create table dawnstride_private.reward_versions (
  version smallint primary key,
  claims_enabled boolean not null default false
);
create table dawnstride_private.milestones (
  version smallint references dawnstride_private.reward_versions,
  day smallint check (day between 1 and 120),
  steps integer not null check (steps > 0),
  photos smallint not null check (photos between 1 and 120),
  kind text not null check (kind in ('major', 'small', 'final')),
  primary key (version, day)
);
insert into dawnstride_private.reward_versions (version) values (1);
insert into dawnstride_private.milestones values
  (1, 10, 100000, 10, 'major'), (1, 30, 300000, 30, 'major'),
  (1, 45, 450000, 45, 'small'), (1, 60, 600000, 60, 'major'),
  (1, 70, 700000, 70, 'small'), (1, 80, 800000, 80, 'small'),
  (1, 90, 900000, 90, 'major'), (1, 98, 980000, 98, 'small'),
  (1, 105, 1050000, 105, 'small'), (1, 113, 1130000, 113, 'small'),
  (1, 120, 1200000, 120, 'final');

create table dawnstride_private.cycles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  version smallint not null references dawnstride_private.reward_versions,
  start_date date not null,
  end_date date generated always as (start_date + 119) stored,
  created_at timestamptz not null default statement_timestamp(),
  settled_at timestamptz,
  final_steps bigint check (final_steps >= 0),
  final_photos integer check (final_photos between 0 and 120),
  unique (user_id, start_date),
  unique (user_id, id, version),
  check ((settled_at is null and final_steps is null and final_photos is null)
      or (settled_at is not null and final_steps is not null and final_photos is not null))
);

create table dawnstride_private.daily_steps (
  user_id uuid not null references auth.users on delete cascade,
  activity_date date not null,
  source text not null check (source in ('ios_core_motion', 'ios_healthkit', 'android_health_connect', 'android_step_sensor')),
  installation_id uuid not null,
  observed_through timestamptz not null,
  revision bigint not null check (revision > 0),
  total_steps integer not null check (total_steps >= 0),
  morning_steps integer not null check (morning_steps >= 0),
  night_steps integer not null check (night_steps >= 0),
  qualifying_steps integer generated always as (morning_steps + night_steps) stored,
  verification text not null check (verification in ('reported', 'verified', 'flagged')),
  review_reason text check (review_reason in ('untrusted_source', 'manual_record', 'suspicious_total')),
  synced_at timestamptz not null,
  primary key (user_id, activity_date),
  check (morning_steps::bigint + night_steps <= total_steps),
  check ((verification = 'flagged') = (review_reason is not null))
);

create table dawnstride_private.claims (
  user_id uuid not null,
  cycle_id uuid not null,
  version smallint not null,
  day smallint not null,
  status text not null default 'submitted' check (status in ('submitted', 'under_review', 'approved', 'issued')),
  submitted_at timestamptz not null,
  updated_at timestamptz not null,
  primary key (cycle_id, day),
  foreign key (user_id, cycle_id, version)
    references dawnstride_private.cycles (user_id, id, version) on delete cascade,
  foreign key (version, day) references dawnstride_private.milestones (version, day)
);

alter table dawnstride_private.reward_versions enable row level security;
alter table dawnstride_private.milestones enable row level security;
alter table dawnstride_private.cycles enable row level security;
alter table dawnstride_private.daily_steps enable row level security;
alter table dawnstride_private.claims enable row level security;
revoke all on all tables in schema dawnstride_private from public, anon, authenticated, service_role;

create table public.dawnstride_profiles (
  user_id uuid primary key references auth.users on delete cascade,
  display_name text,
  avatar_path text,
  revision bigint not null check (revision > 0),
  updated_at timestamptz not null,
  check (display_name is null or (
    char_length(display_name) between 1 and 48 and display_name = btrim(display_name)
    and display_name !~ '[[:cntrl:]]'
    and display_name !~ U&'[\202A-\202E\2066-\2069\200E\200F\061C]'
  )),
  check (avatar_path is null or avatar_path ~ (
    '^' || user_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]jpg$'
  ))
);
alter table public.dawnstride_profiles enable row level security;
revoke all on public.dawnstride_profiles from public, anon, authenticated, service_role;
grant select on public.dawnstride_profiles to authenticated;
create policy "Read your DawnStride profile"
on public.dawnstride_profiles for select to authenticated
using (user_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dawnstride-avatars', 'dawnstride-avatars', false, 204800, array['image/jpeg']);

create policy "Read your private DawnStride avatars"
on storage.objects for select to authenticated
using (
  bucket_id = 'dawnstride-avatars' and owner_id = (select auth.uid())::text
  and split_part(name, '/', 1) = (select auth.uid())::text
);
create policy "Upload a new DawnStride avatar"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'dawnstride-avatars'
  and name ~ ('^' || (select auth.uid())::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]jpg$')
);
create policy "Delete unused DawnStride avatars you own"
on storage.objects for delete to authenticated
using (
  bucket_id = 'dawnstride-avatars' and owner_id = (select auth.uid())::text
  and split_part(name, '/', 1) = (select auth.uid())::text
  and not exists (select 1 from public.dawnstride_profiles
    where user_id = (select auth.uid()) and avatar_path = storage.objects.name)
);

create function dawnstride_private.member_id() returns uuid
language plpgsql stable set search_path = '' as $$
declare member uuid := auth.uid();
begin
  if member is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  return member;
end $$;

create function dawnstride_private.lock_member(member uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended(member::text, 414002));
$$;

create function dawnstride_private.ist_date(moment timestamptz) returns date
language sql immutable strict set search_path = '' as $$
  select timezone('Asia/Kolkata', moment)::date;
$$;

create function dawnstride_private.ist_at(local_date date, local_time time) returns timestamptz
language sql immutable strict set search_path = '' as $$
  select (local_date + local_time) at time zone 'Asia/Kolkata';
$$;

create function dawnstride_private.proposed_start(moment timestamptz) returns date
language sql immutable strict set search_path = '' as $$
  select timezone('Asia/Kolkata', moment)::date
    + (timezone('Asia/Kolkata', moment)::time >= time '06:35')::integer;
$$;

-- Seven complete IST calendar dates after Day 120.
create function dawnstride_private.reconciliation_cutoff(last_day date) returns timestamptz
language sql immutable strict set search_path = '' as $$
  select dawnstride_private.ist_at(last_day + 8, time '00:00');
$$;

create function dawnstride_private.step_windows(activity_day date)
returns table (day_start timestamptz, morning_start timestamptz, morning_end timestamptz,
  night_start timestamptz, day_end timestamptz)
language sql immutable strict set search_path = '' as $$
  select dawnstride_private.ist_at(activity_day, time '00:00'),
    dawnstride_private.ist_at(activity_day, time '06:30'),
    dawnstride_private.ist_at(activity_day, time '08:00'),
    dawnstride_private.ist_at(activity_day, time '23:00'),
    dawnstride_private.ist_at(activity_day + 1, time '00:00');
$$;

create function dawnstride_private.cycle_totals(
  member uuid, first_day date, last_day date
) returns table (steps bigint, photos integer)
language sql stable set search_path = '' as $$
  select
    coalesce((select sum(qualifying_steps) from dawnstride_private.daily_steps
      where user_id = member and verification = 'verified'
        and activity_date between first_day and last_day), 0),
    (select count(*)::integer from public.dawnstride_check_ins
      where user_id = member and status = 'accepted'
        and check_in_date between first_day and last_day);
$$;

-- Call under the per-user lock. Once settled, later photo review corrections
-- affect lifetime photo history and XP while the closed cycle keeps its earned totals.
create function dawnstride_private.settle(member uuid, moment timestamptz) returns void
language sql set search_path = '' as $$
  update dawnstride_private.cycles as cycle
  set settled_at = dawnstride_private.reconciliation_cutoff(cycle.end_date),
      (final_steps, final_photos) = (
        select steps, photos from dawnstride_private.cycle_totals(member, cycle.start_date, cycle.end_date)
      )
  where cycle.user_id = member and cycle.settled_at is null
    and moment >= dawnstride_private.reconciliation_cutoff(cycle.end_date);
$$;

create function dawnstride_private.settle_before_photo_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.status <> 'accepted' then return new; end if;
  perform dawnstride_private.lock_member(case when tg_op = 'INSERT' then new.user_id else old.user_id end);
  perform dawnstride_private.settle(
    case when tg_op = 'INSERT' then new.user_id else old.user_id end, clock_timestamp()
  );
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger dawnstride_settle_before_photo_change
before insert or update of status or delete on public.dawnstride_check_ins
for each row execute function dawnstride_private.settle_before_photo_change();

create function dawnstride_private.save_profile(name_value text, path_value text, expected_revision bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  member uuid := dawnstride_private.member_id();
  prior public.dawnstride_profiles;
  saved public.dawnstride_profiles;
begin
  perform dawnstride_private.lock_member(member);
  select * into prior from public.dawnstride_profiles where user_id = member;
  if expected_revision is distinct from coalesce(prior.revision, 0) then
    raise exception 'Profile changed. Reopen the editor and retry.' using errcode = '40001';
  end if;
  if path_value is not null and (
    split_part(path_value, '/', 1) <> member::text or not exists (
      select 1 from storage.objects where bucket_id = 'dawnstride-avatars'
        and name = path_value and owner_id = member::text
    )
  ) then
    raise exception 'Avatar unavailable.' using errcode = '42501';
  end if;
  insert into public.dawnstride_profiles (user_id, display_name, avatar_path, revision, updated_at)
  values (member, nullif(btrim(name_value), ''), path_value, coalesce(prior.revision, 0) + 1, clock_timestamp())
  on conflict (user_id) do update set display_name = excluded.display_name,
    avatar_path = excluded.avatar_path, revision = excluded.revision, updated_at = excluded.updated_at
  returning * into saved;
  return jsonb_build_object('profile', to_jsonb(saved), 'previousAvatar', prior.avatar_path);
end $$;

create function dawnstride_private.start_cycle(expected_start date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  member uuid := dawnstride_private.member_id();
  moment timestamptz;
  first_day date;
  current_id uuid;
begin
  perform dawnstride_private.lock_member(member);
  moment := clock_timestamp();
  perform dawnstride_private.settle(member, moment);
  select id into current_id from dawnstride_private.cycles
    where user_id = member and end_date >= dawnstride_private.ist_date(moment)
    order by start_date desc limit 1;
  if found then return current_id; end if;
  first_day := dawnstride_private.proposed_start(moment);
  if expected_start is distinct from first_day then
    raise exception 'The start date changed. Refresh to confirm the new start date.' using errcode = '22023';
  end if;
  insert into dawnstride_private.cycles (user_id, version, start_date)
  select member, max(version), first_day from dawnstride_private.reward_versions
  returning id into current_id;
  return current_id;
end $$;

create function dawnstride_private.reward_state(
  reached boolean, meets_requirements boolean, settled boolean, enabled boolean, claim_status text
) returns text language sql immutable set search_path = '' as $$
  select case
    when claim_status is not null then claim_status
    when not reached then 'upcoming'
    when meets_requirements and enabled then 'eligible'
    when settled and not meets_requirements then 'expired'
    else 'locked'
  end;
$$;

create function dawnstride_private.dashboard(selected_cycle uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  member uuid := dawnstride_private.member_id();
  moment timestamptz;
  local_date date;
  cycle dawnstride_private.cycles;
  latest_id uuid;
  active_id uuid;
  selected jsonb;
  rewards jsonb;
  cycle_list jsonb;
  current_day integer := 0;
  phase text;
  cycle_steps bigint := 0;
  cycle_photos integer := 0;
  enabled boolean;
  config_version smallint;
  activity jsonb;
  lifetime bigint;
  last_sync timestamptz;
begin
  perform dawnstride_private.lock_member(member);
  moment := clock_timestamp();
  local_date := dawnstride_private.ist_date(moment);
  perform dawnstride_private.settle(member, moment);
  select id, case when end_date >= local_date then id end
    into latest_id, active_id from dawnstride_private.cycles where user_id = member
    order by start_date desc limit 1;
  select * into cycle from dawnstride_private.cycles
    where id = coalesce(selected_cycle, latest_id) and user_id = member;
  if selected_cycle is not null and cycle.id is null then
    raise exception 'Cycle unavailable.' using errcode = '42501';
  end if;
  config_version := coalesce(cycle.version, (select max(version) from dawnstride_private.reward_versions));
  select claims_enabled into enabled from dawnstride_private.reward_versions where version = config_version;
  if cycle.id is not null then
    current_day := greatest(0, least(120, local_date - cycle.start_date + 1));
    phase := case when cycle.settled_at is not null then 'closed'
      when local_date > cycle.end_date then 'reconciling'
      when local_date < cycle.start_date then 'scheduled' else 'active' end;
    if cycle.settled_at is not null then
      cycle_steps := cycle.final_steps;
      cycle_photos := cycle.final_photos;
    else
      select totals.steps, totals.photos into cycle_steps, cycle_photos
      from dawnstride_private.cycle_totals(member, cycle.start_date, least(cycle.end_date, local_date)) as totals;
    end if;
    selected := jsonb_build_object(
      'id', cycle.id, 'version', cycle.version, 'startDate', cycle.start_date,
      'endDate', cycle.end_date, 'day', current_day, 'remainingDays', 120 - current_day,
      'phase', phase, 'reconcileUntil', dawnstride_private.reconciliation_cutoff(cycle.end_date),
      'qualifyingSteps', cycle_steps, 'approvedPhotos', cycle_photos
    );
  end if;
  select jsonb_agg(jsonb_build_object(
    'day', m.day, 'steps', m.steps, 'photos', m.photos, 'kind', m.kind, 'date', cycle.start_date + (m.day - 1),
    'requirementsMet', cycle.id is not null and local_date >= cycle.start_date + (m.day - 1)
      and cycle_steps >= m.steps and cycle_photos >= m.photos,
    'state', dawnstride_private.reward_state(
      cycle.id is not null and local_date >= cycle.start_date + (m.day - 1),
      cycle_steps >= m.steps and cycle_photos >= m.photos, cycle.settled_at is not null, enabled, claim.status
    ), 'submittedAt', claim.submitted_at, 'updatedAt', claim.updated_at
  ) order by m.day) into rewards
  from dawnstride_private.milestones m
  left join dawnstride_private.claims claim on claim.cycle_id = cycle.id and claim.day = m.day
  where m.version = config_version;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'startDate', start_date, 'endDate', end_date)
    order by start_date desc), '[]'::jsonb) into cycle_list
    from dawnstride_private.cycles where user_id = member;
  select jsonb_build_object(
    'total', total_steps, 'morning', morning_steps, 'night', night_steps,
    'qualifying', qualifying_steps, 'source', source, 'verification', verification,
    'reviewReason', review_reason, 'syncedAt', synced_at
  ) into activity from dawnstride_private.daily_steps where user_id = member and activity_date = local_date;
  select coalesce(sum(total_steps) filter (where verification <> 'flagged'), 0), max(synced_at)
    into lifetime, last_sync from dawnstride_private.daily_steps where user_id = member;
  return jsonb_build_object(
    'serverTime', moment, 'localDate', local_date, 'proposedStart', dawnstride_private.proposed_start(moment),
    'canStart', active_id is null, 'latestCycleId', latest_id, 'activeCycleId', active_id,
    'cycle', selected, 'cycles', cycle_list, 'rewards', rewards, 'claimsEnabled', enabled,
    'daily', activity, 'lifetimeSteps', lifetime, 'lastSync', last_sync,
    'windows', (select jsonb_build_object('morningStart', morning_start,
      'morningEnd', morning_end, 'nightStart', night_start, 'dayEnd', day_end)
      from dawnstride_private.step_windows(local_date))
  );
end $$;

create function dawnstride_private.claim_reward(requested_cycle uuid, milestone_day smallint)
returns text language plpgsql security definer set search_path = '' as $$
declare
  member uuid := dawnstride_private.member_id();
  moment timestamptz;
  cycle dawnstride_private.cycles;
  milestone dawnstride_private.milestones;
  claim_status text;
  steps bigint;
  photos integer;
begin
  perform dawnstride_private.lock_member(member);
  moment := clock_timestamp();
  perform dawnstride_private.settle(member, moment);
  select * into cycle from dawnstride_private.cycles where id = requested_cycle and user_id = member;
  if not found then raise exception 'Cycle unavailable.' using errcode = '42501'; end if;
  select status into claim_status from dawnstride_private.claims where cycle_id = cycle.id and day = milestone_day;
  if found then return claim_status; end if;
  select * into milestone from dawnstride_private.milestones where version = cycle.version and day = milestone_day;
  if not found or not exists (
    select 1 from dawnstride_private.reward_versions where version = cycle.version and claims_enabled
  ) then
    raise exception 'Claims are unavailable.' using errcode = '42501';
  end if;
  if cycle.settled_at is not null then
    steps := cycle.final_steps;
    photos := cycle.final_photos;
  else
    select t.steps, t.photos into steps, photos from dawnstride_private.cycle_totals(
      member, cycle.start_date, least(cycle.end_date, dawnstride_private.ist_date(moment))
    ) t;
  end if;
  if dawnstride_private.ist_date(moment) < cycle.start_date + (milestone.day - 1)
    or steps < milestone.steps or photos < milestone.photos then
    raise exception 'Milestone requirements are incomplete.' using errcode = '42501';
  end if;
  insert into dawnstride_private.claims (user_id, cycle_id, version, day, submitted_at, updated_at)
  values (member, cycle.id, cycle.version, milestone.day, moment, moment);
  return 'submitted';
end $$;

-- Service-only ingress. A trusted native verifier must bind member, installation,
-- source and revision after checking authenticity and window attribution.
-- Inputs are full replacements from one canonical source for the IST date.
create function dawnstride_private.record_steps(
  member uuid, activity_day date, source_name text, installation uuid, observation_end timestamptz,
  source_revision bigint, daily_total integer, morning_total integer, night_total integer,
  trusted_source boolean, manually_entered boolean, review_verified boolean
) returns text language plpgsql security definer set search_path = '' as $$
declare
  moment timestamptz;
  today date;
  prior dawnstride_private.daily_steps;
  result text;
  reason text;
  bounds record;
begin
  if member is null or activity_day is null or not isfinite(activity_day)
    or installation is null or observation_end is null or not isfinite(observation_end)
    or source_revision is null or source_revision <= 0 or daily_total is null
    or morning_total is null or night_total is null or least(daily_total, morning_total, night_total) < 0
    or morning_total::bigint + night_total > daily_total
    or source_name is null or source_name not in ('ios_core_motion', 'ios_healthkit', 'android_health_connect', 'android_step_sensor')
    or trusted_source is null or manually_entered is null or review_verified is null then
    raise exception 'Invalid step aggregate.' using errcode = '22023';
  end if;
  perform dawnstride_private.lock_member(member);
  moment := clock_timestamp();
  today := dawnstride_private.ist_date(moment);
  select * into bounds from dawnstride_private.step_windows(activity_day);
  if observation_end > moment or observation_end <= bounds.day_start
    or observation_end > bounds.day_end
    or (morning_total > 0 and observation_end <= bounds.morning_start)
    or (night_total > 0 and observation_end <= bounds.night_start) then
    raise exception 'Invalid step observation period.' using errcode = '22023';
  end if;
  select * into prior from dawnstride_private.daily_steps where user_id = member and activity_date = activity_day;
  if found then
    if prior.installation_id <> installation or prior.source <> source_name then return 'source_conflict'; end if;
    if source_revision <= prior.revision then return 'duplicate'; end if;
    if observation_end < prior.observed_through then return 'stale'; end if;
  end if;
  perform dawnstride_private.settle(member, moment);
  if activity_day < today - 30 or exists (
    select 1 from dawnstride_private.cycles where user_id = member and settled_at is not null
      and activity_day between start_date and end_date
  ) then return 'closed'; end if;
  -- These are review thresholds, not a cap on daily or qualifying activity.
  reason := case
    when manually_entered then 'manual_record'
    when not trusted_source then 'untrusted_source'
    when daily_total > 150000 or morning_total > 27000 or night_total > 18000
      or morning_total > greatest(0, extract(epoch from (observation_end - bounds.morning_start))) * 5 + 300
      or night_total > greatest(0, extract(epoch from (observation_end - bounds.night_start))) * 5 + 300
    then 'suspicious_total' end;
  result := case when reason is not null then 'flagged'
    when review_verified then 'verified' else 'reported' end;
  insert into dawnstride_private.daily_steps (
    user_id, activity_date, source, installation_id, observed_through, revision,
    total_steps, morning_steps, night_steps, verification, review_reason, synced_at
  ) values (
    member, activity_day, source_name, installation, observation_end, source_revision,
    daily_total, morning_total, night_total, result, reason, moment
  ) on conflict (user_id, activity_date) do update set
    observed_through = excluded.observed_through, revision = excluded.revision,
    total_steps = excluded.total_steps, morning_steps = excluded.morning_steps,
    night_steps = excluded.night_steps, verification = excluded.verification,
    review_reason = excluded.review_reason, synced_at = excluded.synced_at;
  return result;
end $$;

create function dawnstride_private.review_claim(requested_cycle uuid, milestone_day smallint, next_status text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  cycle dawnstride_private.cycles;
  claim dawnstride_private.claims;
  milestone dawnstride_private.milestones;
  moment timestamptz;
  steps bigint;
  photos integer;
begin
  select * into cycle from dawnstride_private.cycles where id = requested_cycle;
  if not found then raise exception 'Cycle unavailable.' using errcode = '42501'; end if;
  perform dawnstride_private.lock_member(cycle.user_id);
  moment := clock_timestamp();
  perform dawnstride_private.settle(cycle.user_id, moment);
  select * into cycle from dawnstride_private.cycles where id = requested_cycle;
  select * into claim from dawnstride_private.claims where cycle_id = requested_cycle and day = milestone_day;
  if not found then raise exception 'Claim unavailable.' using errcode = '42501'; end if;
  if claim.status = next_status then return claim.status; end if;
  if next_status is distinct from (case claim.status when 'submitted' then 'under_review'
      when 'under_review' then 'approved' when 'approved' then 'issued' end)
    or next_status is null then
    raise exception 'Invalid claim transition.' using errcode = '22023';
  end if;
  if next_status in ('approved', 'issued') then
    if not exists (select 1 from dawnstride_private.reward_versions where version = cycle.version and claims_enabled) then
      raise exception 'Claims are unavailable.' using errcode = '42501';
    end if;
    select * into milestone from dawnstride_private.milestones where version = cycle.version and day = milestone_day;
    if cycle.settled_at is not null then
      steps := cycle.final_steps;
      photos := cycle.final_photos;
    else
      select t.steps, t.photos into steps, photos from dawnstride_private.cycle_totals(
        cycle.user_id, cycle.start_date, least(cycle.end_date, dawnstride_private.ist_date(moment))
      ) t;
    end if;
    if steps < milestone.steps or photos < milestone.photos then
      raise exception 'Milestone requirements are incomplete.' using errcode = '42501';
    end if;
  end if;
  update dawnstride_private.claims set status = next_status, updated_at = moment
    where cycle_id = requested_cycle and day = milestone_day;
  return next_status;
end $$;

create function public.dawnstride_challenge(p_cycle_id uuid default null) returns jsonb
language sql security invoker set search_path = '' as $$
  select dawnstride_private.dashboard(p_cycle_id);
$$;
create function public.dawnstride_start_challenge(p_start_date date) returns uuid
language sql security invoker set search_path = '' as $$
  select dawnstride_private.start_cycle(p_start_date);
$$;
create function public.dawnstride_save_profile(p_display_name text, p_avatar_path text, p_revision bigint) returns jsonb
language sql security invoker set search_path = '' as $$
  select dawnstride_private.save_profile(p_display_name, p_avatar_path, p_revision);
$$;
create function public.dawnstride_claim_reward(p_cycle_id uuid, p_day smallint) returns text
language sql security invoker set search_path = '' as $$
  select dawnstride_private.claim_reward(p_cycle_id, p_day);
$$;
create function public.dawnstride_record_steps(
  p_user_id uuid, p_date date, p_source text, p_installation uuid, p_observed_through timestamptz,
  p_revision bigint, p_total integer, p_morning integer, p_night integer,
  p_trusted_source boolean, p_manually_entered boolean, p_review_verified boolean
) returns text language sql security invoker set search_path = '' as $$
  select dawnstride_private.record_steps(p_user_id, p_date, p_source, p_installation,
    p_observed_through, p_revision, p_total, p_morning, p_night,
    p_trusted_source, p_manually_entered, p_review_verified);
$$;
create function public.dawnstride_review_claim(p_cycle_id uuid, p_day smallint, p_status text) returns text
language sql security invoker set search_path = '' as $$
  select dawnstride_private.review_claim(p_cycle_id, p_day, p_status);
$$;

revoke all on all functions in schema dawnstride_private from public, anon, authenticated, service_role;
revoke all on function public.dawnstride_challenge(uuid), public.dawnstride_start_challenge(date),
  public.dawnstride_save_profile(text,text,bigint), public.dawnstride_claim_reward(uuid,smallint),
  public.dawnstride_record_steps(uuid,date,text,uuid,timestamptz,bigint,integer,integer,integer,boolean,boolean,boolean),
  public.dawnstride_review_claim(uuid,smallint,text) from public, anon, authenticated, service_role;
grant execute on function public.dawnstride_challenge(uuid), dawnstride_private.dashboard(uuid),
  public.dawnstride_start_challenge(date), dawnstride_private.start_cycle(date),
  public.dawnstride_save_profile(text,text,bigint), dawnstride_private.save_profile(text,text,bigint),
  public.dawnstride_claim_reward(uuid,smallint), dawnstride_private.claim_reward(uuid,smallint) to authenticated;
grant execute on function
  public.dawnstride_record_steps(uuid,date,text,uuid,timestamptz,bigint,integer,integer,integer,boolean,boolean,boolean),
  dawnstride_private.record_steps(uuid,date,text,uuid,timestamptz,bigint,integer,integer,integer,boolean,boolean,boolean),
  public.dawnstride_review_claim(uuid,smallint,text), dawnstride_private.review_claim(uuid,smallint,text) to service_role;

commit;
