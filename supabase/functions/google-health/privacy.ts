type StoredObject = {bucket:string;name:string};
type PrivacyConfig = {serviceKey:string;supabaseUrl:string};
type Reservation = {status:string;member?:string};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const buckets = ['dawnstride-check-ins','dawnstride-avatars'];
export const freshLogin = (last:unknown, now = Date.now()) => {
  const time = typeof last === "string" ? Date.parse(last) : NaN;
  return Number.isFinite(time) && time <= now && now-time <= 10*60*1000;
};

// Inspect only a token already verified by Supabase Auth. Refreshing a token
// or signing in in a different session does not make an old session fresh.
export function freshOtpSessionId(authorization:string|null, member:string, now=Date.now()): string | null {
  try {
    const segment=authorization?.split(" ")[1]?.split(".")[1];
    if (!segment) return null;
    const claims=JSON.parse(atob(segment.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(segment.length/4)*4,"=")));
    if (claims.sub !== member || typeof claims.session_id !== "string" ||
        !uuid.test(claims.session_id) || !Array.isArray(claims.amr)) return null;
    const recent = claims.amr.some((entry:{method?:string;timestamp?:number} | null) =>
      entry?.method === "otp" && typeof entry.timestamp === "number" &&
      entry.timestamp*1000 <= now && now-entry.timestamp*1000 <= 10*60*1000);
    return recent ? claims.session_id : null;
  } catch {
    return null;
  }
}

export function privacyOperations(config:PrivacyConfig, request:typeof fetch,
  disconnect:(member:string)=>Promise<boolean>) {
  const headers = {apikey:config.serviceKey,Authorization:"Bearer "+config.serviceKey,"Content-Type":"application/json"};
  const call = async (path:string, method:string, body?:unknown) => {
    const response = await request(config.supabaseUrl+path,{
      method,headers,body:body === undefined ? undefined : JSON.stringify(body),
      redirect:"error",signal:AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error("Privacy operation unavailable");
    return response;
  };
  const rpc = async (action:string,member:string|null): Promise<unknown> => (await call(
    "/rest/v1/rpc/dawnstride_privacy_job","POST",{p_action:action,p_member:member}
  )).json();
  const reserve = async (member:string|null,session:string|null): Promise<Reservation> => (await call(
    "/rest/v1/rpc/dawnstride_reserve_deletion","POST",{p_member:member,p_session:session}
  )).json();
  async function remove(objects:unknown, retention = false, member?:string) {
    if (!Array.isArray(objects) || objects.length>100) throw new Error("Invalid deletion batch");
    const pairs = objects as StoredObject[];
    for (const item of pairs) {
      if (!buckets.includes(item.bucket) || (retention && item.bucket !== buckets[0]) ||
        typeof item.name !== "string" || (member && !item.name.startsWith(member+"/")) || !/^[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/i.test(item.name)) {
        throw new Error("Invalid storage path");
      }
    }
    for (const bucket of buckets) {
      const names = pairs.filter(x=>x.bucket===bucket).map(x=>x.name);
      if (names.length) await call("/storage/v1/object/"+bucket,"DELETE",{prefixes:names});
    }
    return pairs.length;
  }
  async function finish(member:string) {
    if (!uuid.test(member)) throw new Error("Invalid member");
    const googleRevoked = await disconnect(member);
    // Bound each attempt; scheduled retries continue if a large account or
    // intermittent network failure prevents the first request from finishing.
    for (let batch=0;batch<4;batch++) {
      const objects = await rpc("objects",member);
      if (!Array.isArray(objects)) throw new Error("Invalid storage result");
      if (!objects.length) {
        await call("/auth/v1/admin/users/"+member,"DELETE",{should_soft_delete:false});
        return {status:"deleted",googleRevoked};
      }
      await remove(objects,false,member);
    }
    return {status:"deletion_pending",googleRevoked};
  }
  async function start(member:string,session:string) {
    const job = await reserve(member,session);
    if (job.status === "reauth_required" || job.status === "deletion_pending") return {status:job.status};
    if (job.status !== "reserved" || job.member !== member) throw new Error("Deletion was not scheduled");
    try {return await finish(member)} catch {return {status:"deletion_pending"}}
  }
  async function maintain(dryRun = false) {
    let completed = 0;
    let pending = 0;
    let removed = 0;
    let retentionError = false;
    if (dryRun) {
      const jobs = await rpc("jobs",null);
      const candidates = await rpc("retention",null);
      if (!Array.isArray(jobs) || !Array.isArray(candidates)) throw new Error("Invalid maintenance preview");
      return {completed,pending:jobs.length,removed,retentionError,eligibleCandidates:candidates.length};
    }

    // Prioritize the retention batch. Deletion reservations prevent overlapping
    // workers from clearing the same account and give failed jobs a retry delay.
    try {removed = await remove(await rpc("retention",null),true)} catch {retentionError = true}
    for (let batch = 0; batch < 2; batch++) {
      const job = await reserve(null,null);
      if (job.status === "idle") break;
      if (job.status !== "reserved" || !job.member) throw new Error("Invalid privacy queue");
      try {
        const result = await finish(job.member);
        if (result.status === "deleted") completed++;
        else pending++;
      } catch {pending++}
    }
    return {completed,pending,removed,retentionError};
  }
  return {start,maintain};
}
