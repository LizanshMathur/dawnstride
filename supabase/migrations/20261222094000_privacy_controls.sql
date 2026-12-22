begin;

-- Deletion is irreversible. Only a server-verified, freshly authenticated request
-- can create a job. The UUID is derived from Auth, never from browser input.
create table dawnstride_private.deletion_jobs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  requested_at timestamptz not null default clock_timestamp()
);
alter table dawnstride_private.deletion_jobs enable row level security;
revoke all on dawnstride_private.deletion_jobs from public, anon, authenticated, service_role;

create function dawnstride_private.privacy_active()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from auth.users where id = auth.uid())
    and not exists(select 1 from dawnstride_private.deletion_jobs where user_id = auth.uid());
$$;
revoke all on function dawnstride_private.privacy_active() from public, anon, authenticated, service_role;
grant execute on function dawnstride_private.privacy_active() to authenticated;

-- Stale JWTs and accounts with deletion in progress cannot access new objects.
create policy "DawnStride active member only" on storage.objects
  as restrictive for all to authenticated
  using (bucket_id not in ('dawnstride-check-ins','dawnstride-avatars') or (select dawnstride_private.privacy_active()))
  with check (bucket_id not in ('dawnstride-check-ins','dawnstride-avatars') or (select dawnstride_private.privacy_active()));
create policy "DawnStride active member only" on public.dawnstride_check_ins
  as restrictive for all to authenticated
  using ((select dawnstride_private.privacy_active()))
  with check ((select dawnstride_private.privacy_active()));
create policy "DawnStride active member only" on public.dawnstride_profiles
  as restrictive for all to authenticated
  using ((select dawnstride_private.privacy_active()))
  with check ((select dawnstride_private.privacy_active()));

create or replace function dawnstride_private.member_id() returns uuid
language plpgsql stable set search_path = '' as $$
declare member uuid := auth.uid();
begin
  if member is null or not dawnstride_private.privacy_active() then
    raise exception 'Sign in with an active account.' using errcode = '42501';
  end if;
  return member;
end $$;

create function dawnstride_private.privacy_job(action text, member uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if action = 'begin' then
    if member is null then raise exception 'Missing member'; end if;
    perform dawnstride_private.lock_member(member);
    if not exists(select 1 from auth.users where id = member) then
      return jsonb_build_object('status','deleted');
    end if;
    insert into dawnstride_private.deletion_jobs(user_id) values(member) on conflict do nothing;
    -- Prevent new OAuth starts, completion and sync while deleting.
    delete from dawnstride_private.google_beta where user_id = member;
    delete from dawnstride_private.google_flows where user_id = member;
    return jsonb_build_object('status','pending');
  elsif action = 'jobs' and member is null then
    return coalesce((select jsonb_agg(user_id) from
      (select user_id from dawnstride_private.deletion_jobs order by requested_at limit 5) j), '[]'::jsonb);
  elsif action = 'objects' and member is not null then
    if not exists(select 1 from dawnstride_private.deletion_jobs where user_id = member) then
      raise exception 'Deletion not requested';
    end if;
    return coalesce((select jsonb_agg(jsonb_build_object('bucket',bucket_id,'name',name)) from (
      select bucket_id,name from storage.objects
      where bucket_id in ('dawnstride-check-ins','dawnstride-avatars')
      and (owner_id = member::text or split_part(name,'/',1) = member::text)
      order by bucket_id,name limit 100
    ) o), '[]'::jsonb);
  elsif action = 'retention' and member is null then
    -- Keep the newest ten approved photos that still exist in storage; keep
    -- ALL photos younger than 72 hours. Check-in status/XP records stay intact.
    return coalesce((select jsonb_agg(jsonb_build_object('bucket','dawnstride-check-ins','name',name)) from (
      with approved as (
        select o.name, row_number() over(partition by c.user_id order by c.check_in_date desc) as rank
        from public.dawnstride_check_ins c join storage.objects o
          on o.bucket_id = 'dawnstride-check-ins' and o.name = c.photo_path
          and o.owner_id = c.user_id::text
        where c.status = 'accepted'
      )
      select o.name from storage.objects o
      left join approved a on a.name = o.name and a.rank <= 10
      where o.bucket_id = 'dawnstride-check-ins' and o.created_at <= clock_timestamp() - interval '72 hours'
        and o.name ~ '^[0-9a-f-]{36}/[0-9]{4}-[0-9]{2}-[0-9]{2}[.]jpg$'
        and a.name is null
      order by o.created_at,o.name limit 100
    ) expired), '[]'::jsonb);
  end if;
  raise exception 'Invalid privacy action';
end $$;

create function public.dawnstride_privacy_job(p_action text,p_member uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select dawnstride_private.privacy_job(p_action,p_member);
$$;
revoke all on function public.dawnstride_privacy_job(text,uuid), dawnstride_private.privacy_job(text,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.dawnstride_privacy_job(text,uuid), dawnstride_private.privacy_job(text,uuid)
  to service_role;
commit;
