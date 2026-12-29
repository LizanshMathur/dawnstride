import {timingSafeEqual} from "node:crypto";
import {
  accountKey, authorizeUrl, digest, exchange, identity, importKeys, ProviderError,
  randomSecret, revoke, rollup, seal, unseal
} from "./google.ts";
import type {Config} from "./google.ts";
import {freshLogin, freshOtpSessionId, privacyOperations} from "./privacy.ts";

const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const cronKeyPattern = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const noCache = {"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
type Backend = {status?:string; [key:string]:unknown};

export async function loadConfig(env: (name:string) => string | undefined): Promise<Config> {
  function required(name: string): string {
    const value = env(name);
    if (!value) throw new Error("Missing configuration");
    return value;
  }
  function url(name: string): URL {
    const result = new URL(required(name));
    if ((result.protocol !== "https:" && !(result.protocol === "http:" &&
        ["localhost","127.0.0.1","kong"].includes(result.hostname))) ||
        result.username || result.password || result.search || result.hash) throw new Error("Invalid configuration");
    return result;
  }
  const app = url("DAWNSTRIDE_ORIGIN");
  const redirect = url("GOOGLE_HEALTH_REDIRECT_URI");
  if (app.pathname !== "/" || !redirect.pathname.endsWith("/google-health/callback")) {
    throw new Error("Invalid OAuth URLs");
  }
  const privacyCronKey = env("DAWNSTRIDE_PRIVACY_CRON_KEY");
  return {
    origin:app.origin,redirectUri:redirect.href,supabaseUrl:url("SUPABASE_URL").origin,
    serviceKey:required("SUPABASE_SERVICE_ROLE_KEY"),clientId:required("GOOGLE_HEALTH_CLIENT_ID"),
    privacyCronKey:privacyCronKey && cronKeyPattern.test(privacyCronKey) ? privacyCronKey : undefined,
    clientSecret:required("GOOGLE_HEALTH_CLIENT_SECRET"),
    ...await importKeys(required("GOOGLE_HEALTH_ENCRYPTION_KEY"),required("GOOGLE_HEALTH_IDENTITY_KEY"))
  };
}

export function handler(config: Config, serverFetch = fetch) {
  const cors = {"Access-Control-Allow-Origin":config.origin,"Vary":"Origin"};
  const service = {apikey:config.serviceKey,"Content-Type":"application/json"};
  const credentialContext = (member: string) => "google-health-refresh:"+member;

  function reply(status: number, payload: unknown): Response {
    return Response.json(payload,{status,headers:{...cors,...noCache}});
  }
  function redirect(result: string): Response {
    const location = new URL("/dashboard.html",config.origin);
    location.searchParams.set("google_health",result);
    return new Response(null,{status:303,headers:{...noCache,Location:location.href}});
  }
  async function db(group: "oauth" | "sync", action: string, member: string | null, input: Record<string,unknown> = {}): Promise<Backend> {
    const res = await serverFetch(config.supabaseUrl+"/rest/v1/rpc/dawnstride_google_"+group,{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(6000),
      headers:{...service,Authorization:"Bearer "+config.serviceKey},
      body:JSON.stringify({p_action:action,p_member:member,p_input:input})
    });
    if (!res.ok) throw new Error("Backend unavailable");
    return await res.json();
  }
  async function authenticated(req: Request): Promise<{id:string;lastSignIn:unknown} | null> {
    const authorization = req.headers.get("authorization");
    if (!authorization || !/^Bearer [A-Za-z0-9_.-]{20,4096}$/i.test(authorization)) return null;
    const session = await serverFetch(config.supabaseUrl+"/auth/v1/user",{
      headers:{apikey:config.serviceKey,Authorization:authorization},redirect:"error",signal:AbortSignal.timeout(6000)
    });
    if (session.status === 401 || session.status === 403) return null;
    if (!session.ok) throw new Error("Auth unavailable");
    const user = await session.json();
    return typeof user?.id === "string" && uuidPattern.test(user.id) && !user.is_anonymous ? {id:user.id,lastSignIn:user.last_sign_in_at} : null;
  }

  async function capture(url: URL): Promise<Response> {
    const [state,...remainingStates] = url.searchParams.getAll("state");
    const [code,...remainingCodes] = url.searchParams.getAll("code");
    const [failure,...remainingFailures] = url.searchParams.getAll("error");
    if (!state || !secretPattern.test(state) || remainingStates.length || remainingCodes.length ||
        remainingFailures.length || Boolean(code) === Boolean(failure) || (code && code.length > 2048)) return redirect("expired");
    const stateHash = await digest(state);
    const sealedCode = code ? await seal(config,"google-health-code:"+stateHash,code) : null;
    const captured = await db("oauth","capture",null,{stateHash,code:sealedCode,result:code?"received":"denied"});
    return redirect(captured.ok === true ? "return" : "expired");
  }

  async function finish(member: string, proof: unknown): Promise<string> {
    if (typeof proof !== "string" || !secretPattern.test(proof)) return "expired";
    const claimed = await db("oauth","claim",member,{proofHash:await digest(proof)});
    const completion = claimed.completion;
    if (claimed.status !== "received" || typeof completion !== "string" ||
        typeof claimed.code !== "string" || typeof claimed.verifier !== "string" ||
        typeof claimed.stateHash !== "string") return claimed.status ?? "error";
    try {
      const code = await unseal(config,"google-health-code:"+claimed.stateHash,claimed.code);
      const verifier = await unseal(config,"google-health-verifier:"+claimed.stateHash,claimed.verifier);
      const token = await exchange(config,serverFetch,{
        grant_type:"authorization_code",code,code_verifier:verifier,redirect_uri:config.redirectUri
      });
      const providerId = await identity(serverFetch,token.access);
      if (!token.refresh) throw new ProviderError("reconnect");
      const linked = await db("oauth","link",member,{
        completion,accountKey:await accountKey(config,providerId),
        credential:await seal(config,credentialContext(member),token.refresh)
      });
      if (typeof linked.removedCredential === "string") {
        await discard(member,linked.removedCredential);
      }
      return linked.status ?? "error";
    } catch (error) {
      await db("oauth","finish",member,{completion}).catch(() => undefined);
      return error instanceof ProviderError ? error.state : "error";
    }
  }
  async function discard(member: string, credential: unknown): Promise<boolean> {
    if (typeof credential !== "string") return true;
    try {
      return await revoke(serverFetch,await unseal(config,credentialContext(member),credential));
    } catch {
      return false;
    }
  }

  const privacy = privacyOperations(config,serverFetch,async member => {
    const removed=await db("sync","disconnect",member);
    if (removed.status!=="disconnected") throw new Error("Disconnect failed");
    return discard(member,removed.credential);
  });

  async function sync(member: string): Promise<Response> {
    const job = await db("sync","begin",member);
    if (job.status !== "ready") return reply(job.status === "forbidden" ? 403 : 200,{
      status:job.status,retryAt:job.retryAt
    });
    const lease = job.lease;
    let completed: Record<string,unknown>;
    let stage = "credentials";
    try {
      if (typeof job.credential !== "string" || typeof job.start !== "string" || typeof job.end !== "string") {
        throw new Error("Invalid sync job");
      }
      const refresh = await unseal(config,credentialContext(member),job.credential);
      stage = "token_refresh";
      const token = await exchange(config,serverFetch,{grant_type:"refresh_token",refresh_token:refresh});
      if (token.refresh && token.refresh !== refresh) {
        stage = "credential_rotation";
        const rotation = await db("sync","rotate",member,{lease,credential:await seal(config,credentialContext(member),token.refresh)});
        if (rotation.status !== "ready") return reply(200,{status:rotation.status});
      }
      stage = "step_rollup";
      const days = await rollup(serverFetch,token.access,job.start,job.end);
      completed = {status:days.length ? "synced" : "no_data",days};
    } catch (error) {
      const provider = error instanceof ProviderError ? error : null;
      completed = provider ? {status:provider.state,retrySeconds:provider.retrySeconds} : {status:"error"};
      console.warn("Google Health sync failed",{stage,status:completed.status,httpStatus:provider?.httpStatus});
    }
    const result = await db("sync","complete",member,{lease,...completed});
    return reply(200,{status:result.status,retryAt:result.retryAt});
  }

  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    const callback = url.pathname.endsWith("/google-health/callback");
    try {
      if (url.pathname.endsWith("/google-health/maintenance")) {
        const supplied = req.headers.get("x-privacy-key");
        if (req.method !== "POST" || !config.privacyCronKey || !supplied ||
            !cronKeyPattern.test(supplied) ||
            !timingSafeEqual(encoder.encode(supplied),encoder.encode(config.privacyCronKey))) {
          return reply(403,{status:"forbidden"});
        }
        const mode=await req.json().catch(()=>null);
        if(mode?.mode!=="run" && mode?.mode!=="dry-run")return reply(400,{status:"error"});
        return reply(200,await privacy.maintain(mode.mode==="dry-run"));
      }
      if (callback) return req.method === "GET" ? await capture(url) : reply(405,{status:"error"});
      if (req.headers.get("origin") !== config.origin) return new Response(null,{status:403,headers:noCache});
      if (req.method === "OPTIONS") return new Response(null,{status:204,headers:{
        ...cors,...noCache,"Access-Control-Allow-Methods":"POST, OPTIONS",
        "Access-Control-Allow-Headers":"authorization, content-type"
      }});
      if (req.method !== "POST") return reply(405,{status:"error"});
      const user = await authenticated(req);
      if (!user) return reply(401,{status:"signed_out"});
      const member=user.id;
      const body = await req.json().catch(() => null);
      switch (body?.action) {
        case "delete_account": {
          if (!config.privacyCronKey) return reply(503,{status:"error"});
          if (body.confirmation !== "DELETE") return reply(400,{status:"confirmation_required"});
          const sessionId = freshOtpSessionId(req.headers.get("authorization"),member);
          if (!sessionId || !freshLogin(user.lastSignIn)) return reply(403,{status:"reauth_required"});
          const result = await privacy.start(member,sessionId);
          return reply(result.status === "reauth_required" ? 403 : 200,result);
        }
        case "start": {
          if (body.consent !== true) return reply(400,{status:"consent_required"});
          const state = randomSecret();
          const proof = randomSecret();
          const verifier = randomSecret();
          const stateHash = await digest(state);
          const started = await db("oauth","start",member,{
            stateHash,proofHash:await digest(proof),
            verifier:await seal(config,"google-health-verifier:"+stateHash,verifier)
          });
          if (started.status !== "started") return reply(403,{status:"forbidden"});
          return reply(200,{status:"started",url:await authorizeUrl(config,state,verifier),proof});
        }
        case "finish":
          return reply(200,{status:await finish(member,body.proof)});
        case "sync":
          return await sync(member);
        case "disconnect": {
          const removed = await db("sync","disconnect",member);
          return reply(200,{status:await discard(member,removed.credential) ? "disconnected" : "revocation_unconfirmed"});
        }
        default:
          return reply(400,{status:"error"});
      }
    } catch {
      return callback ? redirect("error") : reply(503,{status:"error"});
    }
  };
}
