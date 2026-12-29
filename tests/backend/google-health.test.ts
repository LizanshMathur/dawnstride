import assert from "node:assert/strict";
import {handler, loadConfig} from "../../supabase/functions/google-health/handler.ts";
import {digest, ProviderError, randomSecret, rollup, scope, seal, unseal} from "../../supabase/functions/google-health/google.ts";

const providerUrl = "https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:rollUp";
const first = "00000000-0000-4000-8000-000000000101";
const second = "00000000-0000-4000-8000-000000000102";
const origin = "https://beta.example.invalid";
const callback = "https://database.example.invalid/functions/v1/google-health/callback";
const bearer = "authorization-fixture-token";
const testConfiguration: Record<string,string> = {
  DAWNSTRIDE_ORIGIN:origin, GOOGLE_HEALTH_REDIRECT_URI:callback,
  SUPABASE_URL:"https://database.example.invalid", SUPABASE_SERVICE_ROLE_KEY:"mock-service",
  GOOGLE_HEALTH_CLIENT_ID:"test-client", GOOGLE_HEALTH_CLIENT_SECRET:"mock-client-secret",
  GOOGLE_HEALTH_ENCRYPTION_KEY:randomSecret(), GOOGLE_HEALTH_IDENTITY_KEY:randomSecret()
};

const point = (from: string, to: string, count: string | undefined) => ({
  startTime:from,endTime:to,...(count === undefined ? {} : {steps:{countSum:count}})
});
const start = "2028-01-30T18:30:00Z";
const end = "2028-02-01T18:30:00Z";

Deno.test("Google rollUp contract, independent IST morning, night, midnight and month boundaries", async () => {
  const periods = [
    point("2028-01-31T00:30:00Z","2028-01-31T01:00:00Z","600"), // prior to 06:30
    point("2028-01-31T01:00:00Z","2028-01-31T01:30:00Z","500"), // 06:30
    point("2028-01-31T02:00:00Z","2028-01-31T02:30:00Z","400"), // ends at 08:00
    point("2028-01-31T02:30:00Z","2028-01-31T03:00:00Z","300"), // starts at 08:00
    point("2028-01-31T17:00:00Z","2028-01-31T17:30:00Z","200"), // prior to 23:00
    point("2028-01-31T17:30:00Z","2028-01-31T18:00:00Z","100"), // starts at 23:00
    point("2028-01-31T18:00:00Z","2028-01-31T18:30:00Z","50"), // ends at midnight
    point("2028-01-31T18:30:00Z","2028-01-31T19:00:00Z","25"), // belongs to Feb 1
    point("2028-02-01T01:00:00Z","2028-02-01T01:30:00Z","0"),
    point("2028-02-01T17:30:00Z","2028-02-01T18:00:00Z",undefined)
  ];
  let calls = 0;
  const request: typeof fetch = async (url, init) => {
    assert.equal(url,providerUrl);
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body.range,{startTime:"2028-01-30T18:30:00.000Z",endTime:"2028-02-01T18:30:00.000Z"});
    assert.equal(body.dataSourceFamily,"users/me/dataSourceFamilies/all-sources");
    assert.equal(body.windowSize,"1800s");
    if (++calls === 1) return Response.json({rollupDataPoints:periods.slice(0,7),nextPageToken:"second-page"});
    assert.equal(body.pageToken,"second-page");
    return Response.json({rollupDataPoints:periods.slice(6)});
  };
  assert.deepEqual(await rollup(request,"access-fixture",start,end),[
    {day:"2028-01-31",total:2150,morning:900,night:150},
    {day:"2028-02-01",total:25,morning:0,night:null}
  ]);
  assert.equal(calls,2);
});

Deno.test("API absence stays unknown and suspect rollups fail closed", async () => {
  for (const payload of [{},{rollupDataPoints:[]}]) {
    assert.deepEqual(await rollup(async () => Response.json(payload),"mock",start,end),[]);
  }
  for (const row of [
    point("2028-01-31T00:59:59Z","2028-01-31T01:30:00Z","200"),
    point("2028-02-01T18:30:00Z","2028-02-01T19:00:00Z","900"),
    point("2028-01-31T01:00:00Z","2028-01-31T01:30:00Z","-1"),
    {...point("2028-01-31T01:00:00Z","2028-01-31T01:30:00Z",undefined),steps:"invalid"}
  ]) await assert.rejects(rollup(async () => Response.json({rollupDataPoints:[row]}),"mock",start,end),ProviderError);
  await assert.rejects(rollup(async () => new Response(null,{status:429,headers:{"Retry-After":"120"}}),
    "mock",start,end), (e) => e instanceof ProviderError && e.state === "rate_limited" && e.retrySeconds === 120);
});

const syncRequest = () => new Request(callback.replace(/\/callback$/,""),{
  method:"POST",headers:{Origin:origin,Authorization:"Bearer "+bearer},body:'{"action":"sync"}'
});

Deno.test("phone-only, wearable-only and overlapping Google Health steps sync as provisional daily totals", async () => {
  const config = await loadConfig(name=>testConfiguration[name]);
  const credential = await seal(config,"google-health-refresh:"+first,"refresh-fixture");
  const morning = (count: string) => point("2028-01-31T01:00:00Z","2028-01-31T01:30:00Z",count);
  const night = point("2028-01-31T17:30:00Z","2028-01-31T18:00:00Z","50");
  const cases = [
    {source:"phone only",points:[morning("200")],days:[{day:"2028-01-31",total:200,morning:200,night:null}]},
    {source:"wearable only",points:[morning("250"),night],days:[{day:"2028-01-31",total:300,morning:250,night:50}]},
    // Google returns 250 once for the overlapping bucket, plus a phone-only bucket.
    {source:"overlap",points:[morning("250"),point("2028-01-31T01:30:00Z","2028-01-31T02:00:00Z","75"),night],
      days:[{day:"2028-01-31",total:375,morning:325,night:50}]},
    {source:"empty",points:[],days:[]}
  ];
  for (const {source,points,days} of cases) {
    const status = days.length ? "synced" : "no_data";
    let rollupCalls = 0;
    const transport: typeof fetch = async (url, init) => {
      const target = String(url);
      if (target.endsWith("/auth/v1/user")) return Response.json({id:first});
      if (target.endsWith("/rpc/dawnstride_google_sync")) {
        const {p_action,p_member,p_input} = JSON.parse(String(init?.body));
        assert.equal(p_member,first);
        if (p_action === "begin") return Response.json({status:"ready",lease:"test-lease",credential,start,end});
        assert.equal(p_action,"complete");
        assert.deepEqual(p_input,{lease:"test-lease",status,days});
        return Response.json({status});
      }
      if (target === "https://oauth2.googleapis.com/token") return Response.json({access_token:"access-fixture"});
      assert.equal(target,providerUrl);
      rollupCalls++;
      const {dataSourceFamily} = JSON.parse(String(init?.body));
      return Response.json({rollupDataPoints:dataSourceFamily === "users/me/dataSourceFamilies/all-sources" ? points : []});
    };
    const result = await handler(config,transport)(syncRequest());
    assert.deepEqual(await result.json(),{status},source);
    assert.equal(rollupCalls,1,source);
  }
});

Deno.test("OAuth owner and tab proof, fixed callback, code confidentiality, PKCE and scoped Health identity", async () => {
  const config = await loadConfig(name=>testConfiguration[name]);
  let flow: Record<string,unknown> = {};
  let captured = false;
  let consumed = false;
  let tokenCalls = 0;
  let challenge = "";
  const transport: typeof fetch = async (url, init) => {
    const target = String(url);
    if (target.endsWith("/auth/v1/user")) {
      const auth = new Headers(init?.headers).get("Authorization");
      return auth === "Bearer "+bearer ? Response.json({id:first}) :
        auth === "Bearer "+bearer+"-other" ? Response.json({id:second}) : Response.json({}, {status:401});
    }
    if (target.endsWith("/rpc/dawnstride_google_oauth")) {
      const {p_action:action,p_member:member,p_input:input} = JSON.parse(String(init?.body));
      if (action === "start") {
        if (member !== first) return Response.json({status:"forbidden"});
        flow = input;
        return Response.json({status:"started"});
      }
      if (action === "capture") {
        if (input.stateHash !== flow.stateHash || captured) return Response.json({ok:false});
        assert.notEqual(input.code,"test-google-code");
        flow.code = input.code;
        captured = true;
        return Response.json({ok:true});
      }
      if (action === "claim") {
        if (member !== first || input.proofHash !== flow.proofHash || !captured || consumed) {
          return Response.json({status:"expired"});
        }
        consumed = true;
        return Response.json({...flow,status:"received",completion:"mock-completion"});
      }
      assert.equal(action,"link");
      assert.equal(member,first);
      assert.equal(input.accountKey.length,43);
      assert.equal(await unseal(config,"google-health-refresh:"+first,input.credential),"refresh-fixture");
      await assert.rejects(unseal(config,"google-health-refresh:"+second,input.credential));
      return Response.json({status:"connected"});
    }
    if (target === "https://oauth2.googleapis.com/token") {
      tokenCalls++;
      const body = new URLSearchParams(String(init?.body));
      assert.equal(body.get("client_secret"),"mock-client-secret");
      assert.equal(body.get("code"),"test-google-code");
      assert.equal(body.get("redirect_uri"),callback);
      assert.equal(await digest(body.get("code_verifier")!),challenge);
      return Response.json({access_token:"access-fixture",refresh_token:"refresh-fixture",scope});
    }
    assert.equal(target,"https://health.googleapis.com/v4/users/me/identity");
    return Response.json({healthUserId:"fixture-id"});
  };
  const app = handler(config,transport);
  const post = (action: string, body = {}, authorization = bearer, requestOrigin = origin) =>
    app(new Request("https://database.example.invalid/functions/v1/google-health",{
      method:"POST",headers:{Origin:requestOrigin,Authorization:"Bearer "+authorization},
      body:JSON.stringify({action,...(action === "start" ? {consent:true} : {}),...body})
    }));
  assert.equal((await post("start",{},bearer,"https://other.example.invalid")).status,403);
  assert.equal((await post("start",{},"invalid-authorization-token")).status,401);
  assert.equal((await post("start",{},bearer+"-other")).status,403);
  assert.equal((await post("start",{consent:false})).status,400);
  const started = await (await post("start")).json();
  const google = new URL(started.url);
  challenge = google.searchParams.get("code_challenge")!;
  assert.equal(google.searchParams.get("scope"),scope);
  assert.equal(google.searchParams.get("code_challenge_method"),"S256");
  assert.equal(google.searchParams.get("redirect_uri"),callback);
  const state = google.searchParams.get("state")!;
  assert.equal(flow.stateHash,await digest(state));
  assert.equal(flow.proofHash,await digest(started.proof));
  assert.ok(!JSON.stringify(started).includes("mock-client-secret"));
  const destination = (result: string) => origin+"/dashboard.html?google_health="+result;
  assert.equal((await app(new Request(callback+"?state="+randomSecret()+"&code=wrong"))).headers.get("location"),destination("expired"));
  const returned = await app(new Request(callback+"?state="+state+"&code=test-google-code&redirect=https://not-used.invalid"));
  assert.equal(returned.headers.get("location"),destination("return"));
  assert.equal(returned.headers.get("referrer-policy"),"no-referrer");
  assert.equal((await app(new Request(callback+"?state="+state+"&code=test-google-code"))).headers.get("location"),destination("expired"));
  assert.equal((await (await post("finish",{proof:started.proof},bearer+"-other")).json()).status,"expired");
  assert.equal((await (await post("finish",{proof:randomSecret()})).json()).status,"expired");
  assert.equal(tokenCalls,0);
  const result = await (await post("finish",{proof:started.proof})).json();
  assert.deepEqual(result,{status:"connected"});
  assert.equal((await (await post("finish",{proof:started.proof})).json()).status,"expired");
  assert.equal(tokenCalls,1);
});

Deno.test("expired OAuth tokens, unlinked accounts and API errors write no activity and log only safe diagnostics", async () => {
  const config = await loadConfig(name=>testConfiguration[name]);
  const credential = await seal(config,"google-health-refresh:"+first,"refresh-fixture");
  const scenarios = [
    {state:"reconnect",stage:"token_refresh",httpStatus:400},
    {state:"reconnect",stage:"step_rollup",httpStatus:401},
    {state:"unlinked",stage:"step_rollup",httpStatus:400},
    {state:"rate_limited",stage:"step_rollup",httpStatus:429},
    {state:"error",stage:"step_rollup",httpStatus:500}
  ];
  for (const {state,stage,httpStatus} of scenarios) {
    const calls: string[] = [];
    const warnings: unknown[][] = [];
    const privateDetail = "mock token, member ID, and private step data";
    const transport: typeof fetch = async (url, init) => {
      const target = String(url);
      if (target.endsWith("/auth/v1/user")) return Response.json({id:first});
      if (target.endsWith("/rpc/dawnstride_google_sync")) {
        const {p_action,p_member,p_input} = JSON.parse(String(init?.body));
        assert.equal(p_member,first);
        calls.push(p_action);
        if (p_action === "begin") return Response.json({status:"ready",lease:"test-lease",credential,start,end});
        assert.equal(p_action,"complete");
        assert.equal(p_input.status,state);
        assert.equal(p_input.lease,"test-lease");
        assert.equal(p_input.days,undefined);
        return Response.json({status:p_input.status});
      }
      if (target === "https://oauth2.googleapis.com/token") {
        const body = new URLSearchParams(String(init?.body));
        assert.equal(body.get("grant_type"),"refresh_token");
        assert.equal(body.get("refresh_token"),"refresh-fixture");
        if (stage === "token_refresh") {
          return Response.json({error:"invalid_grant",error_description:privateDetail},{status:httpStatus});
        }
        return Response.json({access_token:"access-fixture"});
      }
      assert.equal(target,providerUrl);
      assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer access-fixture");
      return Response.json({error:{message:privateDetail,details:[{
        reason:state === "unlinked" ? "ACCOUNT_NOT_LINKED" : privateDetail
      }]}},{status:httpStatus});
    };
    const warn = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args);
    try {
      const result = await handler(config,transport)(syncRequest());
      assert.deepEqual(await result.json(),{status:state});
    } finally {
      console.warn = warn;
    }
    assert.deepEqual(warnings,[["Google Health sync failed",{stage,status:state,httpStatus}]]);
    assert.deepEqual(calls,["begin","complete"]);
  }
});

Deno.test("account deletion and maintenance require recent authenticated owner and independent cron secret", async () => {
  const cronKey="a".repeat(64);
  const config=await loadConfig(name=>name==="DAWNSTRIDE_PRIVACY_CRON_KEY"?cronKey:testConfiguration[name]);
  let fresh=false, deleted=false, began=false;
  const transport:typeof fetch = async (url, init)=>{
    const target=String(url);
    if(target.endsWith("/auth/v1/user"))return Response.json({
      id:first,last_sign_in_at:new Date(Date.now()-(fresh?2000:660000)).toISOString()
    });
    if(target.endsWith("/rpc/dawnstride_reserve_deletion")){
      const {p_member,p_session}=JSON.parse(String(init?.body));
      assert.equal(p_member,first);
      assert.equal(p_session,second);
      began=true;
      return Response.json({status:"reserved",member:first});
    }
    if(target.endsWith("/rpc/dawnstride_privacy_job")){
      const {p_action,p_member}=JSON.parse(String(init?.body));
      if(p_action==="objects"){assert.equal(p_member,first);return Response.json([]);}
      if(p_action==="jobs"||p_action==="retention"){assert.equal(p_member,null);return Response.json([]);}
    }
    if(target.endsWith("/rpc/dawnstride_google_sync")){
      const {p_action,p_member}=JSON.parse(String(init?.body));
      assert.equal(p_action,"disconnect");assert.equal(p_member,first);
      return Response.json({status:"disconnected"});
    }
    if(target.endsWith("/auth/v1/admin/users/"+first)){
      deleted=true;assert.equal(init?.method,"DELETE");return Response.json({});
    }
    assert.fail("Unexpected privacy test request "+target);
  };
  const app=handler(config,transport);
  const endpoint=config.supabaseUrl+"/functions/v1/google-health";
  const fixtureToken=(recent:boolean)=>"fixture."+btoa(JSON.stringify({sub:first,session_id:second,amr:[{method:"otp",timestamp:Math.floor(Date.now()/1000)-(recent?2:660)}]})).replace(/=+$/,"")+".fixture";
  const request=(body:unknown,src=origin,token=fixtureToken(fresh))=>app(new Request(endpoint,{
    method:"POST",headers:{Origin:src,Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify(body)
  }));
  assert.equal((await request({action:"delete_account",confirmation:"DELETE"},"https://evil.invalid")).status,403);
  assert.equal((await request({action:"delete_account",confirmation:"no"})).status,400);
  assert.equal((await (await request({action:"delete_account",confirmation:"DELETE"})).json()).status,"reauth_required");
  assert.equal(began,false);
  const maintenance=(key:string,mode:string)=>app(new Request(endpoint+"/maintenance",{
    method:"POST",headers:{"x-privacy-key":key,"Content-Type":"application/json"},body:JSON.stringify({mode})
  }));
  assert.equal((await maintenance("wrong","run")).status,403);
  assert.equal((await maintenance(cronKey,"bad")).status,400);
  const result=await (await maintenance(cronKey,"dry-run")).json();
  assert.equal(result.eligibleCandidates,0);assert.equal(deleted,false);
  fresh=true;
  assert.equal((await (await request({action:"delete_account",confirmation:"DELETE"},origin,fixtureToken(false))).json()).status,"reauth_required");
  const finished=await (await request({action:"delete_account",confirmation:"DELETE",member:second})).json();
  assert.equal(finished.status,"deleted");assert.equal(deleted,true);assert.equal(began,true);
});
