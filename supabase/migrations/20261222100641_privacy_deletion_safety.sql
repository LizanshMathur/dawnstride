begin;

-- Hold the same per-member transaction lock used to start deletion. A pending
-- upload commits before the worker lists files or is denied by the updated policy.
create function dawnstride_private.privacy_storage_write()
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare member uuid := auth.uid();
begin
  if member is null then return false; end if;
  perform dawnstride_private.lock_member(member);
  return dawnstride_private.privacy_active();
end $$;
revoke all on function dawnstride_private.privacy_storage_write() from public, anon, authenticated, service_role;
grant execute on function dawnstride_private.privacy_storage_write() to authenticated;

alter policy "DawnStride active member only" on storage.objects
  with check (
    bucket_id not in ('dawnstride-check-ins','dawnstride-avatars')
    or (select dawnstride_private.privacy_storage_write())
  );

alter table dawnstride_private.deletion_jobs
  add column retry_at timestamptz not null default '-infinity';

-- The Edge Function has already verified the JWT and its recent OTP method.
-- Check the session still exists before queuing irreversible work. Both the
-- member request and the maintenance worker reserve jobs through this function.
create function dawnstride_private.reserve_deletion(member uuid, auth_session uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  job_member uuid;
  moment timestamptz;
begin
  if member is null and auth_session is null then
    select user_id into job_member
      from dawnstride_private.deletion_jobs
      where retry_at <= clock_timestamp()
      order by retry_at, requested_at, user_id
      limit 1 for update skip locked;
    if not found then return jsonb_build_object('status','idle'); end if;
  elsif member is null or auth_session is null then
    return jsonb_build_object('status','reauth_required');
  else
    perform dawnstride_private.lock_member(member);
    perform 1 from auth.sessions
      where id = auth_session and user_id = member
        and (not_after is null or not_after > clock_timestamp())
      for share;
    if not found then return jsonb_build_object('status','reauth_required'); end if;
    perform dawnstride_private.privacy_job('begin',member);
    select user_id into job_member
      from dawnstride_private.deletion_jobs
      where user_id = member and retry_at <= clock_timestamp()
      for update;
    if not found then return jsonb_build_object('status','deletion_pending'); end if;
  end if;

  moment := clock_timestamp();
  update dawnstride_private.deletion_jobs set retry_at = moment + interval '5 minutes'
    where user_id = job_member;
  return jsonb_build_object('status','reserved','member',job_member);
end $$;

create function public.dawnstride_reserve_deletion(p_member uuid,p_session uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select dawnstride_private.reserve_deletion(p_member,p_session);
$$;
revoke all on function public.dawnstride_reserve_deletion(uuid,uuid), dawnstride_private.reserve_deletion(uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.dawnstride_reserve_deletion(uuid,uuid), dawnstride_private.reserve_deletion(uuid,uuid)
  to service_role;

commit;
