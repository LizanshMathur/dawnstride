const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const {createRequire}=require('node:module');
const {join}=require('node:path');
const root = join(__dirname,'..','..');
const migrations = join(root,'supabase','migrations');
const {PGlite}=createRequire(join(process.env.DAWNSTRIDE_TEST_DEPS||root,'package.json'))('@electric-sql/pglite');
const a='00000000-0000-4000-8000-000000000001', b='00000000-0000-4000-8000-000000000002';
const sessionA='00000000-0000-4000-8000-000000000101';
const sessionB='00000000-0000-4000-8000-000000000102';
test('privacy jobs, authorization and retention preserve recent and ten most recent approved photos',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon; create role authenticated; create role service_role;
  create schema auth; create schema storage;
  create table auth.users(id uuid primary key);
  create table auth.sessions(id uuid primary key,user_id uuid references auth.users on delete cascade,not_after timestamptz);
  create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(bucket_id text,name text,owner_id text,created_at timestamptz default now(),primary key(bucket_id,name));
  alter table storage.objects enable row level security;
  grant usage on schema auth,storage to authenticated;
  grant select,insert,delete on storage.objects to authenticated;
  insert into auth.users values('${a}'),('${b}');
  insert into auth.sessions values('${sessionA}','${a}',null),('${sessionB}','${b}',now()-interval '1 minute');`);
  for(const file of ['202612200001_check_ins.sql','20261221135705_personal_challenges.sql','20261222080857_google_health.sql','20261222094000_privacy_controls.sql','20261222100641_privacy_deletion_safety.sql','20261229102152_google_step_history.sql']) await db.exec(readFileSync(join(migrations,file),'utf8'));
  // A: 12 old accepted, one old rejected, one old pending, one recent.
  await db.exec(`insert into public.dawnstride_check_ins
    select '${a}', date '2025-01-01'+n, '${a}/'||to_char(date '2025-01-01'+n,'YYYY-MM-DD')||'.jpg',
      now()-interval '5 days', case when n<=12 then 'accepted' when n=13 then 'rejected' else 'pending' end
    from generate_series(1,14)n;
    insert into storage.objects select 'dawnstride-check-ins',photo_path,user_id::text,now()-interval '5 days' from public.dawnstride_check_ins;
    insert into storage.objects values ('dawnstride-check-ins','${a}/2025-08-01.jpg','${a}',now()-interval '71 hours 59 minutes'),
      ('dawnstride-check-ins','${b}/2025-08-01.jpg','${b}',now()-interval '72 hours'),
      ('dawnstride-check-ins','${b}/2025-08-02.jpg','${b}',now()-interval '5 days'),
      ('dawnstride-avatars','${a}/00000000-0000-4000-8000-000000000010.jpg','${a}',now()-interval '10 days');
    insert into public.dawnstride_check_ins values ('${b}','2025-08-02','${b}/2025-08-02.jpg',now()-interval '5 days','accepted');
    insert into dawnstride_private.google_beta values('${a}');
    insert into dawnstride_private.google_connections (user_id,account_key,credential,state)
      values ('${a}','fixture-account','fixture-ciphertext','connected');
    insert into dawnstride_private.google_daily_steps values ('${a}','2025-01-01',2000,1000,1000);
    insert into dawnstride_private.google_flows (user_id,state_hash,proof_hash,verifier,expires_at)
      values ('${a}','fixture-state','fixture-proof','fixture-verifier',now()+interval '10 minutes');`);
  let res=await db.query("select public.dawnstride_privacy_job('retention',null) as v");
  assert.deepEqual(new Set(res.rows[0].v.map(x=>x.name)),new Set([
    ...['02','03','14','15'].map(day=>a+'/2025-01-'+day+'.jpg'),
    b+'/2025-08-01.jpg'
  ]));
  await db.exec("set role authenticated; select set_config('request.jwt.claim.sub','" + a + "',false)");
  await assert.rejects(db.query("select public.dawnstride_privacy_job('begin',$1)",[b]));
  await assert.rejects(db.query('select public.dawnstride_reserve_deletion($1,$2)',[a,sessionA]),/permission denied/);
  await db.exec('reset role; set role service_role;');
  const reserve=async (user,session)=>(await db.query(
    'select public.dawnstride_reserve_deletion($1,$2) as v',[user,session])).rows[0].v;
  assert.equal((await reserve(a,sessionB)).status,'reauth_required');
  assert.equal((await reserve(b,sessionB)).status,'reauth_required');
  assert.equal((await reserve(null,null)).status,'idle');
  assert.deepEqual(await reserve(a,sessionA),{status:'reserved',member:a});
  assert.equal((await reserve(a,sessionA)).status,'deletion_pending');
  assert.equal((await reserve(null,null)).status,'idle');
  res=await db.query("select public.dawnstride_privacy_job('objects',$1) as v",[a]);
  assert.equal(res.rows[0].v.length,16);
  assert.ok(res.rows[0].v.every(x=>x.name.startsWith(a)));
  await assert.rejects(db.query("select public.dawnstride_privacy_job('objects',$1)",[b]));
  await db.exec("reset role; set role authenticated; select set_config('request.jwt.claim.sub','" + a + "',false)");
  res=await db.query("select dawnstride_private.privacy_active() as v");
  assert.equal(res.rows[0].v,false);
  assert.equal((await db.query('select * from public.dawnstride_check_ins')).rows.length,0);
  await assert.rejects(db.query("insert into storage.objects (bucket_id,name,owner_id) values ('dawnstride-avatars',$1,$2)",
    [a+'/00000000-0000-4000-8000-000000000201.jpg',a]),/row-level security/);
  await db.exec("select set_config('request.jwt.claim.sub','" + b + "',false)");
  assert.equal((await db.query("select dawnstride_private.privacy_active() as v")).rows[0].v,true);
  await db.exec('reset role');
  await db.query("update dawnstride_private.deletion_jobs set retry_at = now() - interval '1 second' where user_id=$1",[a]);
  await db.exec('set role service_role;');
  assert.deepEqual(await reserve(null,null),{status:'reserved',member:a});
  assert.equal((await reserve(null,null)).status,'idle');
  await db.exec('reset role');
  // Synthetic Storage API removal preserves history until the separate Auth deletion.
  await db.query("delete from storage.objects where owner_id=$1",[a]);
  assert.equal((await db.query('select * from public.dawnstride_check_ins')).rows.length,15);
  assert.equal((await db.query('select * from dawnstride_private.google_flows')).rows.length,0);
  await db.query("delete from auth.users where id=$1",[a]);
  for(const table of ['deletion_jobs','google_connections','google_daily_steps','google_beta']){
    assert.equal((await db.query('select * from dawnstride_private.'+table)).rows.length,0);
  }
  assert.deepEqual((await db.query('select user_id from public.dawnstride_check_ins')).rows,[{user_id:b}]);
  assert.equal((await db.query('select * from storage.objects')).rows.length,2);
  await db.exec("set role authenticated; select set_config('request.jwt.claim.sub','" + a + "',false)");
  assert.equal((await db.query("select dawnstride_private.privacy_active() as v")).rows[0].v,false);
  await assert.rejects(db.query('select dawnstride_challenge()'),/active account/);
 }finally{await db.close()}
});
