begin;

create table if not exists public.dawnstride_check_ins (
  user_id uuid not null references auth.users (id) on delete cascade,
  check_in_date date not null,
  photo_path text not null,
  submitted_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  primary key (user_id, check_in_date)
);

alter table public.dawnstride_check_ins enable row level security;
revoke all on table public.dawnstride_check_ins from public, anon, authenticated;
grant select on table public.dawnstride_check_ins to authenticated;
grant insert (user_id, check_in_date, photo_path, submitted_at)
on public.dawnstride_check_ins to authenticated;

create policy "Read your DawnStride check-ins"
on public.dawnstride_check_ins for select to authenticated
using (user_id = (select auth.uid()));

create policy "Read your DawnStride morning photo"
on storage.objects for select to authenticated
using (bucket_id = 'dawnstride-check-ins' and owner_id = (select auth.uid())::text);

-- A fixed path allows a retry to finish an already-uploaded submission.
-- Create the private dawnstride-check-ins bucket before enabling the beta.
create policy "Upload your DawnStride morning photo"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'dawnstride-check-ins'
  and name = (select auth.uid())::text || '/' ||
    pg_catalog.to_char(pg_catalog.timezone('Asia/Kolkata', pg_catalog.transaction_timestamp()), 'YYYY-MM-DD') || '.jpg'
  and pg_catalog.timezone('Asia/Kolkata', pg_catalog.transaction_timestamp())::time >= time '06:30'
  and pg_catalog.timezone('Asia/Kolkata', pg_catalog.transaction_timestamp())::time < time '06:35'
);

create policy "Record your uploaded DawnStride check-in"
on public.dawnstride_check_ins for insert to authenticated
with check (
  user_id = (select auth.uid())
  and check_in_date = pg_catalog.timezone('Asia/Kolkata', pg_catalog.statement_timestamp())::date
  and photo_path = user_id::text || '/' || pg_catalog.to_char(check_in_date::timestamp, 'YYYY-MM-DD') || '.jpg'
  and exists (
    select 1 from storage.objects as photo
    where photo.bucket_id = 'dawnstride-check-ins'
      and photo.name = dawnstride_check_ins.photo_path
      and photo.owner_id = dawnstride_check_ins.user_id::text
      and photo.created_at = dawnstride_check_ins.submitted_at
      and pg_catalog.timezone('Asia/Kolkata', photo.created_at)::date = dawnstride_check_ins.check_in_date
      and pg_catalog.timezone('Asia/Kolkata', photo.created_at)::time >= time '06:30'
      and pg_catalog.timezone('Asia/Kolkata', photo.created_at)::time < time '06:35'
  )
);

create or replace function public.dawnstride_today()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  member_id uuid := auth.uid();
  now_ist timestamp := pg_catalog.timezone('Asia/Kolkata', pg_catalog.statement_timestamp());
  local_day date := now_ist::date;
  expected_path text := member_id::text || '/' || pg_catalog.to_char(local_day::timestamp, 'YYYY-MM-DD') || '.jpg';
  photo_uploaded_at timestamptz;
  result jsonb;
begin
  if member_id is null then
    raise exception 'Sign in before checking in.' using errcode = '42501';
  end if;

  select created_at into photo_uploaded_at
  from storage.objects
  where bucket_id = 'dawnstride-check-ins'
    and name = expected_path
    and owner_id = member_id::text;

  if photo_uploaded_at is not null
    and pg_catalog.timezone('Asia/Kolkata', photo_uploaded_at)::date = local_day
    and pg_catalog.timezone('Asia/Kolkata', photo_uploaded_at)::time >= time '06:30'
    and pg_catalog.timezone('Asia/Kolkata', photo_uploaded_at)::time < time '06:35' then
    insert into public.dawnstride_check_ins (user_id, check_in_date, photo_path, submitted_at)
    values (member_id, local_day, expected_path, photo_uploaded_at)
    on conflict (user_id, check_in_date) do nothing;
  end if;

  select pg_catalog.jsonb_build_object('status', check_in.status, 'submittedAt', check_in.submitted_at)
    into result
  from public.dawnstride_check_ins as check_in
  where check_in.user_id = member_id and check_in.check_in_date = local_day;

  return pg_catalog.jsonb_build_object(
    'localDate', local_day,
    'photoPath', expected_path,
    'windowOpen', now_ist::time >= time '06:30' and now_ist::time < time '06:35',
    'checkIn', result
  );
end;
$$;

revoke all on function public.dawnstride_today() from public, anon, authenticated;
grant execute on function public.dawnstride_today() to authenticated;

commit;
