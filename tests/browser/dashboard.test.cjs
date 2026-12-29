const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {readFile} = require('node:fs/promises');
const {join} = require('node:path');
const {createRequire} = require('node:module');
const {test} = require('node:test');

const root = join(__dirname,'..','..');
const fromDeps = createRequire(join(process.env.DAWNSTRIDE_TEST_DEPS || root, 'package.json'));
const {chromium} = fromDeps('playwright-core');
const types = {
  html:'text/html',js:'application/javascript',css:'text/css',png:'image/png',
  webmanifest:'application/manifest+json',webp:'image/webp',svg:'image/svg+xml',woff2:'font/woff2'
};
const fixture = {
  date:'2028-01-31', time:'2028-01-31T01:00:00.000Z', start:'2028-01-31',
  windowOpen:true, status:null, cycle:null, profile:null, lastPath:null,
  uploads:0, removes:0, photoUploads:0, photoFailure:false, avatarFailure:false,
  photoReadsFail:false, challengeFails:false, previous:null
};
const days = [10,30,45,60,70,80,90,98,105,113,120];
const major = [10,30,60,90];
const account = {id:'00000000-0000-4000-8000-000000000001',email:'runner@example.invalid'};
const addDays = (iso, number) => new Date(Date.parse(iso + 'T00:00:00Z') + number * 86400000).toISOString().slice(0,10);
let verified = 0;
let deletionStatus = 'reauth_required';
let health = {allowed:true,hasConnection:false,status:'disconnected',daily:null,cycleWindowSteps:null,history:[]};

function snapshot(picked) {
  const latest = fixture.cycle;
  const previous = fixture.previous;
  const cycle = picked && picked === previous?.id ? previous : latest;
  return {
    serverTime:fixture.time,localDate:fixture.date,proposedStart:fixture.start,canStart:!latest,
    latestCycleId:latest?.id,activeCycleId:latest?.id,cycle,
    cycles:[latest,previous].filter(Boolean),
    googleHealth:health,claimsEnabled:false,daily:fixture.daily||null,lifetimeSteps:fixture.daily?.total||0,lastSync:fixture.daily?.syncedAt||null,
    windows:{
      morningStart:fixture.date+'T01:00:00Z',morningEnd:fixture.date+'T02:30:00Z',
      nightStart:fixture.date+'T17:30:00Z',dayEnd:fixture.date+'T18:30:00Z'
    },
    rewards:days.map(day => ({
      day,kind:day===120?'final':major.includes(day)?'major':'small',
      date:cycle ? addDays(cycle.startDate,day-1) : null,
      steps:day*10000,photos:day,state:cycle && cycle.day>=day?'locked':'upcoming'
    }))
  };
}
async function dispatch(method, details) {
  switch (method) {
    case 'otp':
      assert.equal(details.token,'123456');
      assert.equal(details.email,account.email);
      verified++;
      return {data:{session:{user:account}}};
    case 'history':
      if(fixture.photoReadsFail) return {error:{message:'Offline'}};
      return {data:[
        ...(fixture.status?[{check_in_date:fixture.date,status:fixture.status}]:[]),
        ...(fixture.history||[])
      ]};
    case 'profile':
      return {data:fixture.profile};
    case 'dawnstride_today':
      if(fixture.photoReadsFail) return {error:{message:'Offline'}};
      return {data:{
        localDate:fixture.date,photoPath:account.id+'/'+fixture.date+'.jpg',
        windowOpen:fixture.windowOpen,checkIn:fixture.status?{status:fixture.status}:null
      }};
    case 'dawnstride_challenge':
      return fixture.challengeFails ? {error:{message:'Offline'}} : {data:snapshot(details.p_cycle_id)};
    case 'dawnstride_start_challenge':
      assert.equal(details.p_start_date,fixture.start);
      fixture.cycle ||= {
        id:'cycle-current', startDate:fixture.start, endDate:addDays(fixture.start,119), phase:'active',
        day:1, remainingDays:119, qualifyingSteps:0, approvedPhotos:0
      };
      return {data:fixture.cycle.id};
    case 'dawnstride_save_profile': {
      assert.equal(details.p_revision,fixture.profile?.revision||0);
      const previousAvatar = fixture.profile?.avatar_path;
      fixture.profile = {
        display_name:details.p_display_name,avatar_path:details.p_avatar_path,revision:details.p_revision+1
      };
      return {data:{profile:fixture.profile,previousAvatar}};
    }
    case 'dawnstride-avatars.upload':
      fixture.uploads++;
      if(fixture.avatarFailure) return {error:{message:'Upload failed'}};
      fixture.lastPath = details.path;
      assert.match(details.path,/\.jpg$/);
      assert.ok(details.bytes<=204800 && details.width<=512 && details.height<=512);
      return {data:{path:details.path}};
    case 'dawnstride-avatars.remove':
      fixture.removes++;
      return {data:details.paths.map(name=>({name}))};
    case 'dawnstride-check-ins.upload':
      fixture.photoUploads++;
      if(fixture.photoFailure||fixture.status) return {error:{message:'Unavailable'}};
      fixture.status='pending';
      return {data:{path:details.path}};
    default:
      assert.fail('Unexpected request '+method);
  }
}

function installMock(account) {
  let listener;
  const session = () => localStorage.getItem('mock-session') ? {user:account} : null;
  function makeImage() {
    const canvas=document.createElement('canvas');
    canvas.width=600;canvas.height=300;
    const context=canvas.getContext('2d');
    context.fillStyle='#51936a';
    context.fillRect(0,0,600,300);
    return new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg'));
  }
  window.makeTestImage=makeImage;
  window.supabase={
    createClient:()=>({
      auth:{
        onAuthStateChange(callback) {
          listener=callback;
          setTimeout(()=>callback('INITIAL_SESSION',session()),0);
        },
        signInWithOtp:async()=>({}),
        getSession:async()=>({data:{session:{...session(),access_token:'mock-access'}}}),
        async verifyOtp(details) {
          const result=await window.mockRpc('otp',details);
          localStorage.setItem('mock-session','true');
          listener('SIGNED_IN',session());
          return result;
        },
        async signOut() {
          localStorage.removeItem('mock-session');
          listener('SIGNED_OUT');
          return {};
        }
      },
      rpc:(name,params={})=>window.mockRpc(name,params),
      from(name) {
        const query = {
          select:()=>query,eq:()=>query,order:()=>query,limit:()=>query,lt:()=>query,
          maybeSingle:()=>window.mockRpc('profile',{}),
          then:resolve=>window.mockRpc('history',{}).then(resolve)
        };
        if(!['dawnstride_check_ins','dawnstride_profiles'].includes(name)) throw new Error('Unexpected table');
        return query;
      },
      storage:{
        from:bucket=>({
          async upload(path,blob) {
            const bitmap=await createImageBitmap(blob);
            const details={path,bytes:blob.size,width:bitmap.width,height:bitmap.height};
            bitmap.close();
            return window.mockRpc(bucket+'.upload',details);
          },
          remove:paths=>window.mockRpc(bucket+'.remove',{paths}),
          download:async()=>({data:await makeImage()})
        })
      }
    })
  };
}

test('guest and signed-in dashboard, OTP, photo workflow, profile and connection states', async t => {
  const server = createServer(async (request,response) => {
    try {
      const path = new URL(request.url,'http://localhost').pathname;
      const file = path==='/' ? 'index.html' :
        ['/privacy','/terms','/app','/dashboard'].includes(path)?path.slice(1)+'.html':path.slice(1);
      if(!/^[a-z0-9.-]+$/i.test(file)) throw new Error('Invalid asset path');
      const data = await readFile(join(root,'public',file));
      response.writeHead(200,{'Content-Type':types[file.split('.').at(-1)]});
      response.end(data);
    } catch {
      response.writeHead(404);
      response.end();
    }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try {
    browser=await chromium.launch({
      executablePath:process.env.DAWNSTRIDE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      headless:true
    });
    const context=await browser.newContext({viewport:{width:340,height:860},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    await context.route('**/*',route=>{
      const url=route.request().url();
      if(url.startsWith(origin)) return route.continue();
      if (url.endsWith('/functions/v1/google-health')) {
        const headers = {
          'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
          'Access-Control-Allow-Headers':'authorization, content-type'
        };
        if (route.request().method() === 'OPTIONS') return route.fulfill({status:204,headers});
        const {action,proof,confirmation,consent}=route.request().postDataJSON();
        let state;
        if (action==='finish') {
          assert.equal(proof,'mock-tab-proof');
          health={...health,hasConnection:true,status:'connected'};
          state='connected';
        } else if (action==='sync') {
          const daily = {total:15000,qualifying:5500,morning:4200,night:1300};
          health={...health,lastSync:fixture.time,result:'synced',cycleWindowSteps:5700,daily,history:[
            {date:fixture.date,...daily},
            {date:addDays(fixture.date,-1),total:900,qualifying:200,morning:200,night:null}
          ]};
          state='synced';
        } else if (action==='start') {
          assert.equal(consent,true);
          state='error';
        } else if(action==='delete_account'){
          assert.equal(confirmation,'DELETE');state=deletionStatus;
        } else if (action==='disconnect') {
          health={allowed:true,hasConnection:false,status:'disconnected',daily:null,cycleWindowSteps:null,history:[]};
          state='disconnected';
        } else assert.fail('Unexpected Google Health mock action');
        return route.fulfill({headers,contentType:'application/json',body:JSON.stringify({status:state})});
      }
      if(url.startsWith('https://cdn.jsdelivr.net/npm/@supabase/')) return route.fulfill({
        contentType:'application/javascript',body:'('+installMock.toString()+')('+JSON.stringify(account)+');'
      });
      return route.abort();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.clock.install();
    const rpcCalls=[];
    await page.exposeFunction('mockRpc',(method,details)=>{
      rpcCalls.push(method);
      return dispatch(method,details);
    });
    const text = async (selector, expression) => page.waitForFunction(
      ({selector,source,flags})=>new RegExp(source,flags).test(document.querySelector(selector)?.textContent||''),
      {selector,source:expression.source,flags:expression.flags}
    );
    const view = (selector,state='visible')=>page.locator(selector).waitFor({state});
    const button = selector=>page.locator(selector).click();
    const brandImage = async (selector, file) => {
      const image = page.locator(selector);
      assert.equal(new URL(await image.getAttribute('src'),origin).pathname,'/'+file);
      await image.evaluate(img=>img.decode());
    };
    const noOverflow = async () => assert.ok(await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
    ));
    const journey = () => page.evaluate(() => ({
      day:document.querySelector('#day').textContent,
      trackXP:document.querySelector('#trackXP').textContent,
      xp:document.querySelector('#xp').textContent,
      streak:document.querySelector('#streak').textContent,
      milestones:document.querySelector('#gifts').textContent,
      labels:[...document.querySelectorAll('.stat [data-preview-label]')].map(label=>label.textContent),
      markers:[...document.querySelectorAll('.pin')].map(pin=>[pin.classList.contains('earned'),pin.getAttribute('aria-label')])
    }));
    const assertSimulated = (snapshot,day) => {
      assert.equal(snapshot.day,'Day '+day);
      assert.equal(snapshot.trackXP,(day*50).toLocaleString('en-IN')+' XP');
      assert.equal(snapshot.xp,snapshot.trackXP);
      assert.equal(snapshot.streak,day+(day===1?' day':' days'));
      assert.deepEqual(snapshot.labels,['Preview streak','Preview XP','Preview milestones']);
    };
    await t.test('public homepage keeps its replay, install guide and rewards independent of member data', async () => {
      const desktop = await browser.newContext({viewport:{width:1440,height:900}});
      const desktopPage = await desktop.newPage();
      const homepageErrors = [];
      const externalRequests = [];
      desktopPage.on('pageerror', error=>homepageErrors.push(error.message));
      await desktop.route('**/*',route=>{
        if(route.request().url().startsWith(origin+'/')) return route.continue();
        externalRequests.push(route.request().url());
        return route.abort();
      });
      try {
        await desktopPage.goto(origin);
        await desktopPage.locator('#splash').waitFor({state:'visible'});
        await desktopPage.locator('#splash img').evaluate(img=>img.decode());
        await desktopPage.locator('#splash').waitFor({state:'hidden'});
        const maskable = await desktopPage.evaluate(async () => {
          const img = new Image();
          img.src = '/dawnstride-maskable-512.png';
          await img.decode();
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = img.naturalWidth;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img,0,0);
          const {data} = ctx.getImageData(0,0,canvas.width,canvas.height);
          let gold = 0, outside = 0, transparent = 0;
          for (let i = 0; i < data.length; i += 4) {
            const [r,g,b,a] = data.subarray(i,i+4);
            if (a !== 255) transparent++;
            if (r === 255 && g === 189 && b === 104) gold++;
            if (r === 8 && g === 36 && b === 42) continue;
            const x = (i/4) % canvas.width + 0.5;
            const y = Math.floor((i/4) / canvas.width) + 0.5;
            if (Math.hypot(x-canvas.width/2,y-canvas.height/2) > canvas.width*.4) outside++;
          }
          return {gold,outside,transparent};
        });
        assert.ok(maskable.gold > 10000);
        assert.equal(maskable.outside,0);
        assert.equal(maskable.transparent,0);
        assert.match(await desktopPage.locator('h1').innerText(), /Own your\s+mornings/);
        assert.equal(await desktopPage.locator('#gift-cards').evaluate(
          section=>getComputedStyle(section).gridTemplateColumns.split(' ').length
        ),2);
        assert.ok(await desktopPage.evaluate(async ()=>{
          await document.fonts.ready;
          return document.fonts.check('500 16px Manrope') &&
            document.fonts.check('italic 500 16px News') &&
            document.documentElement.scrollWidth <= innerWidth;
        }));
        await desktopPage.locator('.hero [data-tour]').click();
        await desktopPage.waitForFunction(()=>Number(document.querySelector('#day').textContent)>0);
        await desktopPage.locator('#pause').click();
        assert.match(await desktopPage.locator('#xp').innerText(), /preview XP/);
        await desktopPage.keyboard.press('Escape');
        await desktopPage.locator('#journey').waitFor({state:'hidden'});
        assert.ok(await desktopPage.locator('.hero [data-tour]').evaluate(button=>button===document.activeElement));
        assert.deepEqual(homepageErrors,[]);
        assert.deepEqual(externalRequests,[]);
      } finally {
        await desktop.close();
      }
      await page.goto(origin);
      await brandImage('header .brand img','dawnstride-crest.svg');
      await brandImage('footer .brand img','dawnstride-favicon.svg');
      await brandImage('#gift-face .brand img','dawnstride-crest.svg');
      await noOverflow();
      await view('#splash','hidden');
      await button('#theme');
      await view('html.night');
      await page.reload();
      await view('html.night');
      await noOverflow();
      await button('#theme');
      await view('html.night','hidden');
      await button('#hamb');
      await button('#menu a[href="#gift-cards"]');
      await page.waitForURL('**/#gift-cards');
      assert.match(await page.locator('#gift-cards').evaluate(
        section=>getComputedStyle(section).gridTemplateColumns
      ),/^\d+(\.\d+)?px$/);
      const migration = await readFile(join(root,'supabase/migrations/20261221135705_personal_challenges.sql'),'utf8');
      const schedule = migration.split('insert into dawnstride_private.milestones values')[1].split(';')[0];
      for (const [,day,steps,photos,kind] of schedule.matchAll(/\(1, (\d+), (\d+), (\d+), '(\w+)'\)/g)) {
        await button('#'+kind+' [data-day="'+day+'"]');
        assert.equal(await page.locator('#steps').innerText(), Number(steps).toLocaleString('en-IN'));
        assert.equal(await page.locator('#photos').innerText(), photos);
      }
      assert.equal(await page.locator('.reward-row [data-day]').count(),11);
      await button('.hero [data-tour]');
      await text('#pause',/^Resume$/);
      await button('#days button:last-child');
      await text('#xp',/^6,000 preview XP$/);
      await page.keyboard.press('Escape');
      await button('.hero [data-tour]');
      await text('#xp',/^500 preview XP$/);
      await page.keyboard.press('Escape');
      await button('.hero [data-install]');
      await view('#ios');
      await brandImage('#install img.app','dawnstride-mark.png');
      await text('#ios',/Open as Web App/);
      await button('#platforms button:last-child');
      await text('#android',/Add to Home screen/);
      await view('#install-app','hidden');
      await page.evaluate(()=>{
        const event = new Event('beforeinstallprompt',{cancelable:true});
        event.prompt=()=>{window.installInvoked=true};
        window.dispatchEvent(event);
        if(!event.defaultPrevented) throw new Error('Native prompt was not deferred');
      });
      assert.equal(await page.evaluate(()=>window.installInvoked),undefined);
      await button('#install-app');
      assert.equal(await page.evaluate(()=>window.installInvoked),true);
      await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
      await text('#install-status',/added to your Home Screen/);
      assert.deepEqual(rpcCalls,[]);
      await page.keyboard.press('Escape');
      await button('header .signin');
      await page.waitForURL('**/app#daily');
      await view('#login[open]');
      await brandImage('#login .logo img','dawnstride-crest.svg');
    });
    await t.test('legacy root links forward the query and keep each application destination', async () => {
      for (const [anchor,selector] of [
        ['daily','#login[open]'],['download','#install[open]'],['check-in','#guide[open]'],
        ['dashboard','#trackXP'],['activity','#activity'],['rewards','#rewards']
      ]) {
        const suffix='?from=bookmark#'+anchor;
        await page.goto(origin+'/'+suffix);
        await page.waitForURL(origin+'/app'+suffix);
        await view(selector);
      }
    });
    const manifest = await (await page.request.get(origin+'/manifest.webmanifest')).json();
    await page.goto(origin+manifest.start_url);
    await page.waitForURL('**/app#daily');
    await view('#login[open]');
    await page.goto(origin+'/app');
    for(const path of ['/privacy','/terms']){
      const legal = await page.request.get(origin+path);
      assert.equal(legal.status(),200);
      const copy = await legal.text();
      assert.match(copy,/<a class="brand" href="\/"><img src="\/dawnstride-favicon\.svg"/);
      assert.match(copy,/does not set its own minimum age/i);
      assert.doesNotMatch(copy,/at least 18|adults only|over 18/i);
    }
    await text('#day',/Day 24/);
    await text('#trackXP',/1,200 XP/);
    assert.equal(await page.locator('.pin').count(),11);
    assert.equal(await page.locator('.pin.smallGift').count(),6);
    await view('#runner');
    await brandImage('header .brand img','dawnstride-crest.svg');
    await brandImage('footer .footerBrand img','dawnstride-favicon.svg');
    await noOverflow();

    await button('#theme');
    await view('html.dark');
    await page.reload();
    await view('html.dark');
    await button('#theme');
    await view('html.dark','hidden');
    await t.test('guest replay simulates XP and milestones, then restores the sample',async()=>{
      const sample=await journey();
      const before=rpcCalls.length;
      await button('#play');
      await text('.eyebrow',/^Journey preview$/);
      await text('#target',/Simulated progress/);
      await page.clock.runFor(1250);
      const simulated=await journey();
      assertSimulated(simulated,10);
      assert.equal(simulated.milestones,'1 of 11');
      assert.match(simulated.markers[0][1],/Preview milestone reached/);
      assert.match(simulated.markers[1][1],/Preview milestone ahead/);
      await noOverflow();
      await button('#play');
      assert.deepEqual(await journey(),sample);
      await button('#play');
      await page.clock.runFor(32);
      await page.clock.fastForward(14000);
      await view('#dialog[open]');
      await text('#contents',/Simulated Day 120 · 6,000 XP/);
      assert.deepEqual(await journey(),sample);
      assert.deepEqual(rpcCalls.slice(before),[]);
      await button('#close');
    });
    await button('#guideLink');
    await button('#try-check-in');
    await text('#demo-feedback',/would count/);
    await button('#guide .dismiss');
    await button('#downloadLink');
    await view('#install[open]');
    await button('#install .dismiss');
    await button('nav a[href="#rewards"]');
    await view('#shelf .reward >> nth=0');
    await button('#expand');
    await page.locator('#filter').fill('Small gift');
    assert.equal(await page.locator('#shelf .reward:not([hidden])').count(),6);
    await button('#shelf .reward:not([hidden]) >> nth=0');
    await text('#contents',/Illustrative reward/);
    await brandImage('.ticketBrand img','dawnstride-favicon.svg');
    await button('#close');
    await button('nav a[href="#dashboard"]');

    await button('#checkin');
    await view('#login[open]');
    await button('#login .dismiss');
    await text('#trackXP',/1,200 XP/);
    assert.equal(verified,0);
    await button('#checkin');
    await page.locator('#member-email').fill(account.email);
    await button('#request-code button');
    await page.locator('#member-code').fill('123456');
    await brandImage('#login .logo img','dawnstride-crest.svg');
    await button('#verify-code [type=submit]');
    await page.waitForURL('**/dashboard');
    await text('#trackXP',/^0 XP$/);
    await text('#day',/^Day 0$/);
    await view('#startCycle');
    await brandImage('header .brand img','dawnstride-crest.svg');
    await brandImage('#boot img','dawnstride-favicon.svg');
    await brandImage('footer .footerBrand img','dawnstride-favicon.svg');
    await view('.stepRing i[data-icon="run"] svg');
    await text('#stepStatus',/Connect Google Health to import your step totals/);
    await noOverflow();
    await button('#theme');
    await view('html.dark');
    await noOverflow();
    await button('#startCycle');
    await text('#startConfirmation',/31 Jan 2028/);
    await button('#contents .actions button');
    await text('#day',/^Day 1$/);
    await text('#nextTitle',/9 Feb 2028/);
    await t.test('installed launch and the old iOS shortcut reopen an authenticated dashboard',async()=>{
      await page.goto(origin+manifest.start_url);
      await text('#day',/^Day 1$/);
      const shortcut = await context.newPage();
      try {
        await shortcut.exposeFunction('mockRpc',dispatch);
        await shortcut.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
        await shortcut.goto(origin+'/?from=old-shortcut');
        await shortcut.waitForURL('**/dashboard?from=old-shortcut');
        await shortcut.waitForFunction(()=>document.querySelector('#day').textContent==='Day 1');
      } finally {
        await shortcut.close();
      }
    });
    await page.clock.setFixedTime(new Date('2041-08-19T06:00:00Z'));
    await page.reload();
    await text('#day',/^Day 1$/);
    await text('.date',/2028/);
    await view('html.dark');
    await page.setViewportSize({width:1280,height:900});
    await noOverflow();
    await button('#theme');
    await view('html.dark','hidden');
    await noOverflow();
    await page.setViewportSize({width:340,height:860});

    const file = {
      name:'fixture.jpg',mimeType:'image/jpeg',
      buffer:Buffer.from(await page.evaluate(async()=>Array.from(new Uint8Array(await (await window.makeTestImage()).arrayBuffer()))))
    };
    await button('#profile');
    await button('#editProfile');
    await view('#profileDialog[open]');
    await page.locator('#displayName').fill('Anya <runner>');
    await page.locator('#avatarFile').setInputFiles(file);
    await text('#profileStatus',/Photo ready/);
    await view('#profilePreview img');
    await button('#saveProfile');
    await view('#profileDialog[open]','hidden');
    await text('#hello',/Anya <runner>/);
    assert.equal(await page.locator('#hello runner').count(),0);
    assert.ok(fixture.profile.avatar_path);
    await view('#profile img');
    await page.reload();
    await view('#profile img');
    await button('#profile');
    await button('#editProfile');
    await view('#removeAvatar');
    fixture.avatarFailure=true;
    await page.locator('#avatarFile').setInputFiles(file);
    await text('#profileStatus',/Photo ready/);
    await button('#saveProfile');
    await text('#profileStatus',/Couldn’t confirm the save/);
    assert.ok(fixture.profile.avatar_path);
    fixture.avatarFailure=false;
    await page.locator('#avatarFile').setInputFiles(file);
    await text('#profileStatus',/Photo ready/);
    const initialAvatar = fixture.profile.avatar_path;
    await button('#saveProfile');
    await view('#profileDialog[open]','hidden');
    assert.notEqual(fixture.profile.avatar_path,initialAvatar);
    assert.equal(fixture.removes,2);
    await button('#profile');
    await button('#editProfile');
    await view('#removeAvatar');
    await button('#removeAvatar');
    await button('#saveProfile');
    await view('#profileDialog[open]','hidden');
    assert.equal(fixture.profile.avatar_path,null);
    await view('#profile img','hidden');
    assert.equal(fixture.removes,3);

    await button('#checkin');
    await text('#photoStatus',/Check-in is open/);
    fixture.photoFailure=true;
    await page.locator('#camera').setInputFiles(file);
    await page.locator('#confirm button').focus();
    await page.keyboard.down('Enter');
    await text('#photoStatus',/Upload unconfirmed/);
    await page.keyboard.up('Enter');
    fixture.photoFailure=false;
    await page.locator('#confirm button').focus();
    await page.keyboard.down('Enter');
    await text('#photoStatus',/Awaiting review/);
    await page.keyboard.up('Enter');
    await view('#photoTools','hidden');
    assert.equal(fixture.photoUploads,2);
    await button('#checkStatus');
    await text('#photoStatus',/Awaiting review/);
    assert.equal(fixture.photoUploads,2);
    fixture.status='accepted';
    await button('#checkStatus');
    await text('#photoStatus',/Photo accepted/);
    await button('#close');
    await text('#trackXP',/^50 XP$/);
    await text('#streak',/1 day/);
    await t.test('member replay increments 50 XP per day and restores actual progress',async()=>{
      const actual=await journey();
      assert.equal(actual.xp,'50 XP');
      assert.equal(actual.streak,'1 day');
      assert.equal(actual.milestones,'0 of 11');
      const before=rpcCalls.length;
      await page.emulateMedia({reducedMotion:'no-preference'});
      await button('nav a[href="#rewards"]');
      await button('#tour');
      await text('.eyebrow',/^Journey preview$/);
      await page.clock.runFor(550);
      const first=await journey();
      const day=Number(first.day.split(' ')[1]);
      assert.ok(day>1 && day<10,first.day);
      assertSimulated(first,day);
      assert.equal(first.milestones,'0 of 11');
      await page.clock.runFor(1400);
      const later=await journey();
      const laterDay=Number(later.day.split(' ')[1]);
      assert.ok(laterDay>=10 && laterDay<30,later.day);
      assertSimulated(later,laterDay);
      assert.equal(later.milestones,'1 of 11');
      assert.equal(later.markers[0][0],true);
      assert.match(later.markers[0][1],/Preview milestone reached/);
      await button('#play');
      assert.deepEqual(await journey(),actual);
      await button('#play');
      await page.clock.runFor(32);
      await page.clock.fastForward(20000);
      await view('#dialog[open]');
      await text('#contents',/Simulated Day 120 · 6,000 XP/);
      assert.deepEqual(await journey(),actual);
      assert.ok(rpcCalls.slice(before).every(method=>
        ['dawnstride_today','dawnstride_challenge','history'].includes(method)));
      await button('#close');
      await page.emulateMedia({reducedMotion:'reduce'});
    });
    await button('nav a[href="#activity"]');
    await text('#activityXP',/1 accepted/);
    assert.ok(await page.locator('#dates button[aria-label*="Accepted"]').count()>0);
    fixture.status='rejected';
    await button('#refresh');
    await text('#activityXP',/0 accepted/);

    fixture.windowOpen=false;
    fixture.status=null;
    fixture.history=[{check_in_date:'2028-01-30',status:'accepted'}];
    await button('nav a[href="#dashboard"]');
    await button('#refresh');
    await text('#xp',/^50 XP$/);
    await text('#streak',/^0 days$/);
    await button('#checkin');
    await text('#photoStatus',/Check-in is closed/);
    await view('#photoTools','hidden');
    fixture.photoReadsFail=true;
    await button('#checkStatus');
    await text('#photoStatus',/Couldn’t confirm/);
    await button('#close');
    fixture.photoReadsFail=false;
    fixture.challengeFails=true;
    await button('#refresh');
    await text('#cycleStatus',/Couldn’t sync challenge/);
    fixture.challengeFails=false;
    fixture.previous={
      id:'cycle-archive',startDate:'2027-09-01',endDate:'2027-12-29',day:120,phase:'closed',
      remainingDays:0,qualifyingSteps:100000,approvedPhotos:8
    };
    await button('#refresh');
    await button('nav a[href="#rewards"]');
    await view('#rewardCycle');
    await page.locator('#rewardCycle').selectOption('cycle-archive');
    await text('#rewardSummary',/1 Sept? 2027/);
    await text('#rewardAvailability',/claims are paused/i);
    await button('#shelf .reward >> nth=0');
    await text('#milestonePhotos',/8 of 10/);
    await button('#close');
    await button('#profile');
    await button('#signOut');
    await page.waitForURL('**/app#daily');
    await view('#login[open]');
    await text('#trackXP',/1,200 XP/);
    await page.evaluate(() => {
      localStorage.setItem('mock-session','true');
      sessionStorage.setItem('dawnstride-google-health-proof','mock-tab-proof');
    });
    await page.goto(origin+'/dashboard.html?google_health=return&source=legacy');
    await view('#googleHealthDialog[open]');
    await text('#googleHealthFeedback',/Google Health connected/);
    await text('#googleHealthDialog',/phone and wearable steps, synced fitness app records, and manually logged steps/);
    await text('#refreshGoogleHealth',/Agree and refresh steps/);
    assert.equal(new URL(page.url()).search,'?source=legacy');
    await button('#refreshGoogleHealth');
    await text('#googleHealthFeedback',/step data refreshed/);
    await text('#googleHealthLastSync',/Last successful sync/);
    await button('#closeGoogleHealth');
    await text('#dailyTotal',/15,000/);
    await text('#dailyQualifying',/5,500 provisional qualifying steps/);
    await text('#morningSteps',/4,200 steps/);
    await text('#nightSteps',/1,300 steps/);
    await text('#stepSource',/Google Health.*Provisional/);
    await text('#googleCycleSteps',/^5,700$/);
    await text('#cycleSteps',/^0$/);
    await button('nav a[href="#activity"]');
    await view('#googleStepHistoryTable');
    const importedDays = page.locator('#googleStepHistoryDays tr');
    assert.equal(await importedDays.count(),2);
    assert.deepEqual(await importedDays.nth(0).locator('td').allTextContents(),['15,000','4,200','1,300','5,500']);
    assert.deepEqual(await importedDays.nth(1).locator('td').allTextContents(),['900','200','—','200']);
    await noOverflow();
    const darkHistory = await page.locator('html.dark').count();
    await button('#theme');
    await view(darkHistory ? 'html:not(.dark)' : 'html.dark');
    await noOverflow();
    await button('#theme');
    await button('nav a[href="#dashboard"]');
    fixture.daily={source:'android_health_connect',verification:'verified',syncedAt:fixture.time,
      total:1800,qualifying:800,morning:800,night:0};
    await button('#refresh');
    await text('#dailyTotal',/^1,800$/);
    await text('#stepSource',/Health Connect.*Verified/);
    await text('#googleCycleSteps',/^5,700$/);
    await button('nav a[href="#activity"]');
    await text('#googleStepHistoryDays',/15,000/);
    await button('nav a[href="#dashboard"]');
    fixture.daily=null;
    await button('#profile');
    await button('#googleHealthMenu');
    assert.ok(await page.locator('#connectGoogleHealth').isDisabled());
    await page.locator('#approveGoogleHealth').check();
    assert.ok(await page.locator('#connectGoogleHealth').isEnabled());
    await button('#connectGoogleHealth');
    await text('#googleHealthFeedback',/Couldn’t reach Google Health/);
    await button('#closeGoogleHealth');
    await button('#profile');await button('#googleHealthMenu');
    assert.ok(await page.locator('#connectGoogleHealth').isDisabled());
    await button('#disconnectGoogleHealth');
    await text('#googleHealthFeedback',/imports|imported steps/);
    await button('#closeGoogleHealth');
    await text('#dailyQualifying',/No step data/);
    await button('nav a[href="#activity"]');
    await view('#googleStepHistory','hidden');
    assert.equal(await importedDays.count(),0);
    await button('nav a[href="#dashboard"]');
    await button('#profile');
    await button('#privacySettings');
    await view('#privacyDialog[open]');
    assert.ok(await page.locator('#deleteAccount').isDisabled());
    await page.locator('#deleteConfirmation').fill('delete');
    assert.ok(await page.locator('#deleteAccount').isDisabled());
    await page.locator('#deleteConfirmation').fill('DELETE');
    await button('#deleteAccount');
    await text('#deleteStatus',/new email code/);
    await button('#closePrivacy');
    await button('#profile');
    await button('#privacySettings');
    deletionStatus='deleted';
    await page.locator('#deleteConfirmation').fill('DELETE');
    await button('#deleteAccount');
    await page.waitForURL('**/app#daily');
    await view('#login[open]');
    assert.deepEqual(errors,[]);
  } finally {
    if(browser) await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
});
