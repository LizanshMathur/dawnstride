import assert from "node:assert/strict";
import {freshOtpSessionId, privacyOperations} from "../../supabase/functions/google-health/privacy.ts";

const member = "00000000-0000-4000-8000-000000000001";
const session = "00000000-0000-4000-8000-000000000101";
const other = "00000000-0000-4000-8000-000000000002";
const now = new Date("2028-01-31T01:00:00Z").valueOf();

Deno.test("only a current OTP method on the authenticated session can request deletion", () => {
  function authorization(age: number, sub = member, method = "otp") {
    const claims = {sub,session_id:session,amr:[{method,timestamp:Math.floor(now/1000)-age}]};
    return "Bearer header."+btoa(JSON.stringify(claims)).replace(/=+$/,"")+".signature";
  }
  assert.equal(freshOtpSessionId(authorization(600),member,now),session);
  assert.equal(freshOtpSessionId(authorization(601),member,now),null);
  assert.equal(freshOtpSessionId(authorization(-1),member,now),null);
  assert.equal(freshOtpSessionId(authorization(1,other),member,now),null);
  assert.equal(freshOtpSessionId(authorization(1,member,"password"),member,now),null);
});

Deno.test("dry-run, scheduled retry, 72-hour removal and hard Auth deletion follow Storage order", async () => {
  const supabaseUrl = "https://storage-fixture.example.invalid";
  const photo = {bucket:"dawnstride-check-ins",name:member+"/2028-01-29.jpg"};
  const avatar = {bucket:"dawnstride-avatars",name:member+"/"+session+".jpg"};
  const expired = {bucket:"dawnstride-check-ins",name:other+"/2028-01-22.jpg"};
  let objects = [photo,avatar];
  let blocked = true;
  let reserved = false;
  let queued = false;
  let deleted = false;
  let removed = false;
  let disconnects = 0;
  const transport: typeof fetch = async (url, init) => {
    const path = String(url).slice(supabaseUrl.length);
    const body = JSON.parse(String(init?.body));
    if (path.endsWith("/dawnstride_reserve_deletion")) {
      if (body.p_member) {
        assert.equal(body.p_member,member);
        assert.equal(body.p_session,session);
        queued = true;
      }
      if (!queued || deleted || reserved) return Response.json({status:"idle"});
      reserved = true;
      return Response.json({status:"reserved",member});
    }
    if (path.endsWith("/dawnstride_privacy_job")) {
      if (body.p_action === "jobs") return Response.json(queued ? [member] : []);
      if (body.p_action === "retention") return Response.json(removed ? [] : [expired]);
      assert.equal(body.p_action,"objects");
      assert.equal(body.p_member,member);
      return Response.json(objects);
    }
    if (path.startsWith("/storage/v1/object/")) {
      assert.equal(init?.method,"DELETE");
      if (body.prefixes[0] === expired.name) {
        assert.equal(path,"/storage/v1/object/dawnstride-check-ins");
        removed = true;
        return Response.json([expired]);
      }
      assert.ok(body.prefixes.every((name: string)=>name.startsWith(member+"/")));
      if (blocked) return Response.json({}, {status:503});
      objects = objects.filter(item=>!body.prefixes.includes(item.name));
      return Response.json([]);
    }
    assert.equal(path,"/auth/v1/admin/users/"+member);
    assert.equal(init?.method,"DELETE");
    assert.equal(body.should_soft_delete,false);
    assert.deepEqual(objects,[]);
    deleted = true;
    return Response.json({});
  };
  const privacy = privacyOperations({supabaseUrl,serviceKey:"mock"},transport,async user => {
    assert.equal(user,member);
    disconnects++;
    return true;
  });
  assert.equal((await privacy.maintain(true)).eligibleCandidates,1);
  assert.equal(removed,false);
  assert.equal((await privacy.start(member,session)).status,"deletion_pending");
  assert.equal(deleted,false);
  assert.equal((await privacy.maintain()).removed,1);
  assert.equal(deleted,false);
  assert.equal(disconnects,1);
  blocked = false;
  reserved = false; // Model lease expiry in the SQL fixture.
  assert.equal((await privacy.maintain()).completed,1);
  assert.equal(deleted,true);
  assert.equal(disconnects,2);
});

Deno.test("a cross-account storage path fails closed before any delete call", async () => {
  const supabaseUrl = "https://storage-fixture.example.invalid";
  const transport: typeof fetch = async (url) => {
    if (String(url).endsWith("/dawnstride_reserve_deletion")) return Response.json({status:"reserved",member});
    assert.ok(String(url).endsWith("/dawnstride_privacy_job"));
    return Response.json([{bucket:"dawnstride-check-ins",name:other+"/2028-01-31.jpg"}]);
  };
  const privacy = privacyOperations({supabaseUrl,serviceKey:"mock"},transport,async () => true);
  assert.equal((await privacy.start(member,session)).status,"deletion_pending");
});
