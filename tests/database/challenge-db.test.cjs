const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {createRequire} = require('node:module');
const {test} = require('node:test');

const root = join(__dirname,'..','..');
const migrations = join(root,'supabase','migrations');
const fromDeps = createRequire(join(process.env.DAWNSTRIDE_TEST_DEPS || root, 'package.json'));
const {PGlite} = fromDeps('@electric-sql/pglite');
const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';
const device = '00000000-0000-4000-8000-000000000003';
const otherDevice = '00000000-0000-4000-8000-000000000004';
const avatarPath = first + '/' + device + '.jpg';

test('personal calendars, steps, reconciliation, profiles and claim authorization', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create schema storage;
      create schema fixture;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
      create table storage.buckets (
        id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
      );
      create table storage.objects (
        bucket_id text, name text, owner_id text default auth.uid()::text, created_at timestamptz default clock_timestamp(),
        primary key (bucket_id, name)
      );
      alter table storage.objects enable row level security;
      grant usage on schema auth, storage, fixture to authenticated;
      grant select, insert, delete on storage.objects to authenticated;
      create function fixture.clock() returns timestamptz language sql volatile as
        'select current_setting(''fixture.ist_time'')::timestamp at time zone ''Asia/Kolkata''';
      insert into auth.users (id) values ('${first}'), ('${second}');
    `);
    const migration = readFileSync(join(migrations,'20261221135705_personal_challenges.sql'), 'utf8');
    const photosMigration = readFileSync(join(migrations,'202612200001_check_ins.sql'), 'utf8');
    await db.exec(photosMigration.replace(/pg_catalog\.(?:transaction|statement)_timestamp\(\)/g, 'fixture.clock()'));
    // Run the shipped SQL verbatim once, then replace only its clock for dated fixtures.
    await db.exec('begin;');
    await db.exec(migration.replace(/^begin;\s*|\s*commit;\s*$/g, ''));
    await db.exec('rollback;');
    await db.exec(migration.replaceAll('clock_timestamp()', 'fixture.clock()'));
    async function value(sql, params = []) {
      return (await db.query(sql, params)).rows[0]?.value;
    }
    async function role(name, member = '') {
      await db.exec(`reset role; set role ${name};`);
      await value("select set_config('request.jwt.claim.sub', $1, false) as value", [member]);
    }
    const time = local => value("select set_config('fixture.ist_time', $1, false) as value", [local]);
    const dashboard = (id = null) => value('select dawnstride_challenge($1) as value', [id]);
    const start = day => value('select dawnstride_start_challenge($1) as value', [day]);
    const claim = (id, day = 10) => value('select dawnstride_claim_reward($1, $2::smallint) as value', [id,day]);
    const save = (name, path, revision) =>
      value('select dawnstride_save_profile($1, $2, $3) as value', [name,path,revision]);
    const reward = (data, day = 10) => data.rewards.find(item => item.day === day);
    async function steps(day, amount, {
      user = first, installation = device, revision = 1, source = 'android_health_connect',
      trustworthy = true, manual = false, verified = true, morning = amount, night = 0, observed = null
    } = {}) {
      return value(`select dawnstride_record_steps($1,$2,$3,$4,
        coalesce($5::timestamptz, (($2::date + 1)::timestamp at time zone 'Asia/Kolkata')),
        $6,$7,$8,$9,$10,$11,$12) as value`,
      [user,day,source,installation,observed,revision,amount,morning,night,trustworthy,manual,verified]);
    }
    async function photo(day, status, user = first) {
      await db.query(`insert into dawnstride_check_ins (user_id, check_in_date, photo_path, submitted_at, status)
        values ($1, $2, $1::uuid::text || '/' || $2::date || '.jpg',
          ($2::date + time '06:31') at time zone 'Asia/Kolkata', $3)`, [user,day,status]);
    }

    await time('2028-01-30 06:29:59');
    await role('authenticated', first);
    const today = () => value('select dawnstride_today() as value');
    const photoPath = first + '/2028-01-30.jpg';
    const upload = () => db.query(`insert into storage.objects (bucket_id,name,created_at)
      values ('dawnstride-check-ins',$1,fixture.clock())`, [photoPath]);
    assert.equal((await today()).windowOpen, false);
    await assert.rejects(upload(), /row-level security/);
    await time('2028-01-30 06:30:00');
    assert.equal((await today()).windowOpen, true);
    await upload();
    assert.equal((await today()).checkIn.status, 'pending');
    await assert.rejects(upload(), /duplicate key/);
    assert.equal((await today()).checkIn.status, 'pending');
    await time('2028-01-30 06:35:00');
    assert.equal((await today()).windowOpen, false);

    await time('2028-01-31 06:34:59');
    await role('anon');
    await assert.rejects(dashboard(), /permission denied/);
    await role('authenticated', first);
    assert.equal((await dashboard()).cycle, null);
    const cycle = await start('2028-01-31');
    assert.equal(await start('2028-01-31'), cycle);
    const firstCalendar = await dashboard();
    assert.equal(reward(firstCalendar).date, '2028-02-09');
    assert.equal(reward(firstCalendar, 120).date, '2028-05-29');
    assert.equal(firstCalendar.cycle.day, 1);
    assert.equal(firstCalendar.claimsEnabled, false);
    assert.deepEqual(firstCalendar.rewards.map(r => r.day), [10,30,45,60,70,80,90,98,105,113,120]);
    await assert.rejects(steps('2028-01-31', 1000), /permission denied/);

    await time('2028-02-28 06:35:00');
    await role('authenticated', second);
    await assert.rejects(start('2028-02-28'), /start date changed/);
    assert.equal((await dashboard()).proposedStart, '2028-02-29');
    const secondCycle = await start('2028-02-29');
    assert.notEqual(secondCycle, cycle);
    assert.equal((await dashboard()).cycle.day, 0);
    assert.equal(reward(await dashboard()).date, '2028-03-09');
    await assert.rejects(dashboard(cycle), /Cycle unavailable/);
    await assert.rejects(claim(cycle), /Cycle unavailable/);
    await assert.rejects(save('Other person', avatarPath, 0), /Avatar unavailable/);

    await role('authenticated', first);
    await db.query("insert into storage.objects (bucket_id, name) values ('dawnstride-avatars', $1)", [avatarPath]);
    const profile = await save('Anya सिंह', avatarPath, 0);
    assert.equal(profile.profile.display_name, 'Anya सिंह');
    await assert.rejects(save('Stale draft', null, 0), /Profile changed/);
    await assert.rejects(save('a\u202eb', null, 1), /check constraint/);
    assert.equal((await db.query("delete from storage.objects where name = $1 returning name", [avatarPath])).rows.length, 0);
    await role('authenticated', second);
    assert.equal((await db.query('select * from dawnstride_profiles')).rows.length, 0);
    assert.equal((await db.query("select name from storage.objects where name = $1", [avatarPath])).rows.length, 0);
    assert.equal((await db.query("delete from storage.objects where name = $1 returning name", [avatarPath])).rows.length, 0);
    await assert.rejects(db.query("update dawnstride_profiles set display_name = 'Other person'"), /permission denied/);
    await role('authenticated', first);
    assert.equal((await save('Anya', null, 1)).previousAvatar, avatarPath);
    assert.equal((await db.query("delete from storage.objects where name = $1 returning name", [avatarPath])).rows.length, 1);

    await db.exec('reset role');
    const windowAt = local => value(`select case
      when at_time >= morning_start and at_time < morning_end then 'morning'
      when at_time >= night_start and at_time < day_end then 'night'
      else 'outside' end as value
      from dawnstride_private.step_windows($1::timestamp::date),
        lateral (select $1::timestamp at time zone 'Asia/Kolkata' as at_time) as event`, [local]);
    for (const [local, expected] of [
      ['2028-01-31 06:29:59','outside'], ['2028-01-31 06:30:00','morning'],
      ['2028-01-31 07:59:59','morning'], ['2028-01-31 08:00:00','outside'],
      ['2028-01-31 23:00:00','night'], ['2028-02-01 00:00:00','outside']
    ]) assert.equal(await windowAt(local), expected);
    assert.equal(await value("select (date '2028-12-31' + 9)::text as value"), '2029-01-09');

    await time('2028-02-08 23:58:00');
    await role('service_role');
    assert.equal(await steps('2028-01-31', 5000), 'verified');
    assert.equal(await steps('2028-02-01', 15000), 'verified');
    assert.equal(await steps('2028-02-01', 15000), 'duplicate');
    assert.equal(await steps('2028-02-01', 30000, {installation:otherDevice}), 'source_conflict');
    assert.equal(await steps('2028-02-01', 30000, {source:'ios_healthkit'}), 'source_conflict');
    await assert.rejects(steps('2028-02-02', 1000, {observed:'2028-02-02T06:30:00+05:30'}), /observation period/);
    await assert.rejects(steps('2028-02-02', 1000, {morning:0,night:1000,observed:'2028-02-02T23:00:00+05:30'}), /observation period/);
    await assert.rejects(steps('2028-02-02', 1000, {observed:'2028-02-03T00:00:01+05:30'}), /observation period/);
    await role('authenticated', first);
    assert.equal((await dashboard()).cycle.qualifyingSteps, 20000);
    assert.equal((await dashboard()).lifetimeSteps, 20000);

    await role('service_role');
    for (const day of [2,3,4,5,6,7,8]) {
      const stepDate = '2028-02-0' + day;
      await steps(stepDate, 10000, day === 8 ? {observed:'2028-02-08T23:57:59+05:30'} : {});
    }
    await steps('2028-02-08', 20000, {revision:2,observed:'2028-02-08T23:57:59+05:30'});
    await db.exec('reset role');
    await db.exec('update dawnstride_private.reward_versions set claims_enabled = true');
    await role('authenticated', first);
    assert.equal((await dashboard()).cycle.qualifyingSteps, 100000);
    assert.equal(reward(await dashboard()).state, 'upcoming');
    await assert.rejects(claim(cycle), /incomplete/);

    await time('2028-02-09 07:00:00');
    await role('service_role');
    assert.equal(await steps('2028-02-08', 5000, {revision:3}), 'verified');
    await db.exec('reset role');
    await photo('2028-01-31','accepted');
    for (const day of [1,2,3,4,5,6,7,8]) await photo('2028-02-0' + day, 'accepted');
    await photo('2028-02-09','pending');
    await role('authenticated', first);
    const locked = await dashboard();
    assert.equal(locked.cycle.qualifyingSteps, 85000);
    assert.equal(locked.cycle.approvedPhotos, 9);
    assert.equal(reward(locked).state, 'locked');
    await assert.rejects(claim(cycle), /incomplete/);

    await time('2028-02-11 12:00:00');
    await role('service_role');
    assert.equal(await steps('2028-02-10', 15000), 'verified');
    assert.equal(await steps('2028-02-09', 150000, {morning:0, manual:true}), 'flagged');
    assert.equal(await steps('2028-02-11', 30000, {observed:'2028-02-11T11:59:59+05:30'}), 'flagged');
    await role('authenticated', first);
    assert.equal((await dashboard()).cycle.qualifyingSteps, 100000);
    assert.equal(reward(await dashboard()).state, 'locked');
    await assert.rejects(claim(cycle), /incomplete/);
    await db.exec('reset role');
    await db.exec("update dawnstride_check_ins set status = 'accepted' where check_in_date = '2028-02-09'");
    await role('authenticated', first);
    await db.exec('reset role');
    await db.exec('update dawnstride_private.reward_versions set claims_enabled = false');
    await role('authenticated', first);
    const paused = await dashboard();
    assert.equal(reward(paused).requirementsMet, true);
    assert.equal(reward(paused).state, 'locked');
    await assert.rejects(claim(cycle), /Claims are unavailable/);
    await db.exec('reset role');
    await db.exec('update dawnstride_private.reward_versions set claims_enabled = true');
    await role('authenticated', first);
    const eligible = await dashboard();
    assert.equal(eligible.cycle.day, 12);
    assert.equal(reward(eligible).state, 'eligible');
    assert.equal(reward(eligible,30).date, '2028-02-29');
    assert.equal(await claim(cycle), 'submitted');
    assert.equal(await claim(cycle), 'submitted');
    await assert.rejects(value("select dawnstride_review_claim($1,10::smallint,'issued') as value",[cycle]), /permission denied/);
    await role('service_role');
    const review = status => value('select dawnstride_review_claim($1,10::smallint,$2) as value',[cycle,status]);
    await assert.rejects(review('issued'), /Invalid claim transition/);
    assert.equal(await review('under_review'), 'under_review');
    assert.equal(await review('approved'), 'approved');

    await time('2028-05-29 23:59:59');
    await role('authenticated', first);
    assert.equal((await dashboard()).cycle.day, 120);
    assert.equal((await dashboard()).canStart, false);
    await time('2028-05-30 06:00:00');
    assert.equal((await dashboard()).cycle.phase, 'reconciling');
    assert.equal((await dashboard()).canStart, true);
    const nextCycle = await start('2028-05-30');
    assert.notEqual(nextCycle, cycle);
    assert.equal((await dashboard()).cycle.approvedPhotos, 0);
    assert.equal((await dashboard()).cycle.qualifyingSteps, 0);
    assert.equal((await dashboard()).lifetimeSteps, 100000);
    assert.equal(reward(await dashboard(cycle)).state, 'approved');
    await role('service_role');
    assert.equal(await steps('2028-05-29', 5000), 'verified');
    await time('2028-06-06 00:00:00');
    assert.equal(await steps('2028-05-29', 15000, {revision:2}), 'closed');
    await db.exec('reset role');
    await db.exec("update dawnstride_check_ins set status = 'rejected' where check_in_date = '2028-02-09'");
    assert.equal(await value('select count(*)::int as value from dawnstride_private.claims'), 1);
    await role('authenticated', first);
    const closed = await dashboard(cycle);
    assert.equal(closed.cycle.phase, 'closed');
    assert.equal(closed.cycle.qualifyingSteps, 105000);
    assert.equal(closed.cycle.approvedPhotos, 10);
    assert.equal(reward(closed,30).state, 'expired');
    await role('service_role');
    assert.equal(await review('issued'), 'issued');
    await role('authenticated', first);
    assert.equal(reward(await dashboard(cycle)).state, 'issued');

    await db.exec('reset role');
    const googleMigration = readFileSync(join(migrations,'20261222080857_google_health.sql'),'utf8');
    await db.exec(googleMigration.replaceAll('clock_timestamp()', 'fixture.clock()'));
    await assert.rejects(db.exec('update dawnstride_private.reward_versions set claims_enabled = true'),
      /dawnstride_claims_paused/);
    await db.query('insert into dawnstride_private.google_beta (user_id) values ($1)',[first]);
    const oauth = (action, member, input = {}) =>
      value('select dawnstride_google_oauth($1,$2,$3::jsonb) as value',[action,member,JSON.stringify(input)]);
    const googleSync = (action, member, input = {}) =>
      value('select dawnstride_google_sync($1,$2,$3::jsonb) as value',[action,member,JSON.stringify(input)]);
    await role('authenticated', first);
    await assert.rejects(oauth('start',first),/permission denied/);
    await assert.rejects(googleSync('begin',first),/permission denied/);
    assert.equal((await dashboard()).googleHealth.allowed,true);
    await role('authenticated', second);
    assert.equal((await dashboard()).googleHealth.allowed,false);

    await time('2028-06-06 07:34:00');
    await role('service_role');
    const flow = {stateHash:'test-hash',proofHash:'tab-proof-hash',verifier:'encrypted-verifier'};
    const captureFlow = capture => oauth('capture',null,{stateHash:capture,code:'encrypted-code',result:'received'});
    assert.equal((await oauth('start',second,flow)).status,'forbidden');
    await oauth('start',first,flow);
    assert.equal((await captureFlow('wrong-state')).ok,false);
    assert.equal((await captureFlow(flow.stateHash)).ok,true);
    assert.equal((await captureFlow(flow.stateHash)).ok,false);
    assert.equal((await oauth('claim',first,{proofHash:'wrong-proof'})).status,'expired');
    assert.equal((await oauth('claim',second,{proofHash:flow.proofHash})).status,'forbidden');
    const claimed = await oauth('claim',first,{proofHash:flow.proofHash});
    assert.equal(claimed.code,'encrypted-code');
    assert.equal(claimed.verifier,'encrypted-verifier');
    assert.equal((await oauth('claim',first,{proofHash:flow.proofHash})).status,'expired');
    assert.equal((await oauth('link',first,{
      completion:claimed.completion,accountKey:'fingerprint-fixture',credential:'encrypted-token'
    })).status,'connected');
    await db.exec('reset role');
    await db.query('insert into dawnstride_private.google_beta (user_id) values ($1)',[second]);
    await role('service_role');
    const otherFlow = {...flow,stateHash:'other-hash'};
    await oauth('start',second,otherFlow);
    assert.equal((await captureFlow(otherFlow.stateHash)).ok,true);
    const other = await oauth('claim',second,{proofHash:otherFlow.proofHash});
    assert.equal((await oauth('link',second,{
      completion:other.completion,accountKey:'fingerprint-fixture',credential:'different-encrypted-token'
    })).status,'already_linked');
    await oauth('start',second,otherFlow);
    await time('2028-06-06 07:44:00');
    assert.equal((await captureFlow(otherFlow.stateHash)).ok,false);

    await db.exec('reset role');
    await db.query(`insert into dawnstride_private.google_daily_steps values ($1,'2028-05-28',100,0,null)`,[first]);
    const historyMigration = readFileSync(join(migrations,'20261229102152_google_step_history.sql'),'utf8');
    await db.exec(historyMigration.replaceAll('clock_timestamp()', 'fixture.clock()'));
    await role('service_role');
    let batch = await googleSync('begin',first);
    assert.equal(batch.start,'2028-05-29T18:30:00Z');
    assert.equal(batch.end,'2028-06-06T02:00:00Z');
    assert.equal((await googleSync('begin',first)).status,'rate_limited');
    const imports = [
      {day:'2028-05-29',total:900,morning:900,night:0}, // settled prior cycle
      {day:'2028-06-05',total:6000,morning:2000,night:1000},
      {day:'2028-06-06',total:2500,morning:1000,night:null}
    ];
    const saveBatch = (status, days = status==='synced' ? imports : []) =>
      googleSync('complete',first,{lease:batch.lease,status,days});
    const synced = await saveBatch('synced');
    assert.equal(synced.status,'synced');
    assert.equal(synced.cycleWindowSteps,4000);
    assert.equal((await saveBatch('synced')).status,'superseded');
    await role('authenticated',first);
    let provisional = await dashboard();
    assert.equal(provisional.googleHealth.daily.total,2500);
    assert.equal(provisional.googleHealth.daily.night,null);
    assert.deepEqual(provisional.googleHealth.history,[
      {date:'2028-06-06',total:2500,morning:1000,night:null,qualifying:1000},
      {date:'2028-06-05',total:6000,morning:2000,night:1000,qualifying:3000},
      {date:'2028-05-28',total:100,morning:0,night:null,qualifying:0}
    ]);
    assert.equal(provisional.googleHealth.cycleWindowSteps,4000);
    assert.equal(provisional.cycle.qualifyingSteps,0);
    assert.equal(provisional.lifetimeSteps,105000);
    assert.equal((await dashboard(cycle)).googleHealth.cycleWindowSteps,0);
    assert.equal(provisional.claimsEnabled,false);
    await role('authenticated',second);
    assert.equal((await dashboard()).googleHealth.daily,null);
    assert.deepEqual((await dashboard()).googleHealth.history,[]);
    await assert.rejects(db.query('select * from dawnstride_private.google_daily_steps'),/permission denied/);
    await time('2028-06-06 07:46:00');
    await role('service_role');
    batch = await googleSync('begin',first);
    assert.equal((await saveBatch('synced')).cycleWindowSteps,4000);
    assert.equal(await steps('2028-06-05',6000,{morning:3000}),'verified');
    assert.equal(await steps('2028-06-06',1200,{morning:800,observed:'2028-06-06T02:00:00Z'}),'verified');
    await role('authenticated',first);
    provisional = await dashboard();
    assert.equal(provisional.googleHealth.daily.total,2500);
    assert.equal(provisional.daily.total,1200);
    assert.equal(provisional.googleHealth.cycleWindowSteps,4000);
    assert.equal(provisional.cycle.qualifyingSteps,3800);
    await time('2028-06-06 07:48:00');
    await role('service_role');
    batch = await googleSync('begin',first);
    const revised = {...imports[2],total:500,morning:250};
    assert.equal((await saveBatch('synced',[revised])).cycleWindowSteps,250);
    await role('authenticated',first);
    assert.deepEqual((await dashboard()).googleHealth.history.map(day=>day.date),['2028-06-06','2028-05-28']);
    await time('2028-06-06 07:50:00');
    await role('service_role');
    batch = await googleSync('begin',first);
    const empty = await saveBatch('no_data');
    assert.equal(empty.status,'no_data');
    assert.equal(empty.cycleWindowSteps,null);
    await role('authenticated',first);
    assert.equal((await dashboard()).googleHealth.daily,null);
    assert.equal((await dashboard()).googleHealth.result,'no_data');
    assert.deepEqual((await dashboard()).googleHealth.history.map(day=>day.date),['2028-05-28']);
    await db.exec('reset role');
    await db.query(`insert into dawnstride_private.google_daily_steps
      select $1, date '2028-05-27' - n, 100, 50, null from generate_series(0,30) n`,[first]);
    await role('authenticated',first);
    const recent = (await dashboard()).googleHealth.history;
    assert.equal(recent.length,30);
    assert.equal(recent[0].date,'2028-05-28');
    assert.equal(recent.at(-1).date,'2028-04-29');
    await time('2028-06-06 07:52:00');
    await role('service_role');
    batch = await googleSync('begin',first);
    await db.exec('reset role');
    await db.query('delete from dawnstride_private.google_beta where user_id = $1',[first]);
    await role('authenticated',first);
    assert.deepEqual((await dashboard()).googleHealth.history,[]);
    await role('service_role');
    assert.equal((await googleSync('disconnect',first)).credential,'encrypted-token');
    assert.equal((await saveBatch('synced')).status,'forbidden');
    await db.exec('reset role');
    await db.query('insert into dawnstride_private.google_beta values ($1)',[first]);
    await role('service_role');
    assert.equal((await saveBatch('synced')).status,'disconnected');
    await role('authenticated',first);
    assert.equal((await dashboard()).googleHealth.hasConnection,false);
    assert.deepEqual((await dashboard()).googleHealth.history,[]);
    assert.equal((await dashboard()).cycle.qualifyingSteps,3800);
  } finally {
    await db.close();
  }
});
