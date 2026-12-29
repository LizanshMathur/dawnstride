export const scope = "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly";
const tokenEndpoint = "https://oauth2.googleapis.com/token";
const healthEndpoint = "https://health.googleapis.com/v4/users/me";
const bucketMs = 30 * 60 * 1000;
const istMs = 19800000;

export type Config = {
  origin: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
  supabaseUrl: string;
  serviceKey: string;
  privacyCronKey?: string;
  encryptionKey: CryptoKey;
  identityKey: CryptoKey;
};

export class ProviderError extends Error {
  constructor(public state: string, public retrySeconds = 60, public httpStatus?: number) {
    super(state);
  }
}

const encoder = new TextEncoder();

export function base64url(bytes: Uint8Array<ArrayBuffer>): string {
  return btoa(String.fromCharCode(...bytes)).replace(/=+$/, "").replaceAll("+", "-").replaceAll("/", "_");
}
function decode(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid encoding");
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}
export function randomSecret(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}
export async function digest(value: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}
export async function importKeys(encryption: string, identity: string) {
  const aes = decode(encryption);
  const hmac = decode(identity);
  if (aes.length !== 32 || hmac.length !== 32 || encryption === identity) throw new Error("Invalid key setup");
  return {
    encryptionKey: await crypto.subtle.importKey("raw", aes, "AES-GCM", false, ["encrypt", "decrypt"]),
    identityKey: await crypto.subtle.importKey("raw", hmac, {name:"HMAC", hash:"SHA-256"}, false, ["sign"])
  };
}
export async function seal(config: Config, context: string, value: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:encoder.encode(context)},
    config.encryptionKey, encoder.encode(value));
  return "v1." + base64url(iv) + "." + base64url(new Uint8Array(bytes));
}
export async function unseal(config: Config, context: string, value: string): Promise<string> {
  const [version, iv, bytes, extra] = value.split(".");
  if (version !== "v1" || extra !== undefined) throw new Error("Invalid envelope");
  return new TextDecoder().decode(await crypto.subtle.decrypt({
    name:"AES-GCM",iv:decode(iv),additionalData:encoder.encode(context)
  },config.encryptionKey,decode(bytes)));
}
export async function accountKey(config: Config, providerId: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC",config.identityKey,encoder.encode(providerId))));
}

export async function authorizeUrl(config: Config, state: string, verifier: string): Promise<string> {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    response_type:"code",client_id:config.clientId,redirect_uri:config.redirectUri,
    access_type:"offline",prompt:"consent select_account",scope,state,
    code_challenge:await digest(verifier),code_challenge_method:"S256"
  }).toString();
  return url.href;
}

function retryAfter(value: string | null): number {
  if (!value) return 60;
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isFinite(seconds) ? Math.min(86400,Math.max(60,seconds)) : 60;
}
async function providerJson(request: typeof fetch, url: string, options: RequestInit): Promise<Record<string, unknown>> {
  const response = await request(url,{...options,redirect:"error",signal:AbortSignal.timeout(8000)});
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const reasons = Array.isArray(body?.error?.details)
      ? body.error.details.map((detail: {reason?:string} | null) => detail?.reason) : [];
    if (reasons.includes("ACCOUNT_NOT_LINKED")) throw new ProviderError("unlinked",60,response.status);
    if (response.status === 429 || body?.error?.status === "RESOURCE_EXHAUSTED" ||
        reasons.includes("RATE_LIMIT_EXCEEDED") || reasons.includes("QUOTA_EXCEEDED")) {
      throw new ProviderError("rate_limited",retryAfter(response.headers.get("retry-after")),response.status);
    }
    if (response.status === 401 || body?.error === "invalid_grant" ||
        reasons.includes("ACCESS_TOKEN_SCOPE_INSUFFICIENT")) throw new ProviderError("reconnect",60,response.status);
    throw new ProviderError("error",60,response.status);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ProviderError("error");
  return body;
}

export async function exchange(config: Config, request: typeof fetch, params: Record<string,string>) {
  const body = await providerJson(request,tokenEndpoint,{
    method:"POST",body:new URLSearchParams({...params,client_id:config.clientId,client_secret:config.clientSecret})
  });
  const granted = typeof body.scope === "string" ? body.scope.split(/\s+/) : [];
  if (typeof body.access_token !== "string" || !body.access_token ||
      (params.grant_type === "authorization_code" && !granted.includes(scope)) ||
      (granted.length > 0 && !granted.includes(scope))) throw new ProviderError("reconnect");
  return {access:body.access_token, refresh:typeof body.refresh_token === "string" ? body.refresh_token : null};
}
export async function identity(request: typeof fetch, access: string): Promise<string> {
  const body = await providerJson(request,healthEndpoint+"/identity",{headers:{Authorization:"Bearer "+access}});
  if (typeof body.healthUserId !== "string" || !/^[A-Za-z0-9-]{1,63}$/.test(body.healthUserId)) {
    throw new ProviderError("error");
  }
  return body.healthUserId;
}
export async function revoke(request: typeof fetch, refresh: string): Promise<boolean> {
  try {
    const result = await request("https://oauth2.googleapis.com/revoke",{
      method:"POST",body:new URLSearchParams({token:refresh}),redirect:"error",signal:AbortSignal.timeout(8000)
    });
    return result.ok;
  } catch {
    return false;
  }
}

export type Daily = {day:string; total:number; morning:number|null; night:number|null};

function boundary(value: unknown): number {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00(?:\.0+)?(?:Z|\+00:00)$/.test(value)) {
    throw new ProviderError("error");
  }
  return Date.parse(value);
}

export async function rollup(request: typeof fetch, access: string, start: string, end: string): Promise<Daily[]> {
  const startMs = boundary(start);
  const endMs = boundary(end);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs ||
      (startMs + istMs) % 86400000 !== 0 || (endMs - startMs) % bucketMs !== 0 ||
      endMs - startMs > 30 * 86400000) throw new ProviderError("error");
  if (startMs === endMs) return [];
  const headers = {Authorization:"Bearer "+access,"Content-Type":"application/json"};
  const range = {startTime:new Date(startMs).toISOString(),endTime:new Date(endMs).toISOString()};
  const buckets = new Map<number,number>();
  const pageTokens = new Set<string>();
  let pageToken = "";
  for (;;) {
    const page = await providerJson(request,healthEndpoint+"/dataTypes/steps/dataPoints:rollUp",{
      method:"POST",headers,body:JSON.stringify({
        range,windowSize:"1800s",pageSize:1440,dataSourceFamily:"users/me/dataSourceFamilies/all-sources",
        ...(pageToken ? {pageToken} : {})
      })
    });
    const rows = page.rollupDataPoints;
    if (rows !== undefined && !Array.isArray(rows)) throw new ProviderError("error");
    // Protobuf JSON omits repeated fields when there are no rows.
    // An unrelated payload is a schema error, not a successful empty sync.
    if (rows === undefined && Object.keys(page).some(key => key !== "nextPageToken")) throw new ProviderError("error");
    for (const row of rows ?? []) {
      const begin = boundary(row?.startTime);
      const until = boundary(row?.endTime);
      if (!(begin >= startMs && until <= endMs) || until - begin !== bucketMs ||
          (begin - startMs) % bucketMs !== 0) throw new ProviderError("error");
      if (row.steps !== undefined && (!row.steps || typeof row.steps !== "object" || Array.isArray(row.steps))) {
        throw new ProviderError("error");
      }
      const sum = row.steps?.countSum;
      if (sum === undefined) continue;
      if (typeof sum !== "string" || !/^\d+$/.test(sum) || Number(sum) > 2147483647) throw new ProviderError("error");
      const count = Number(sum);
      if (buckets.has(begin) && buckets.get(begin) !== count) throw new ProviderError("error");
      buckets.set(begin,count);
    }
    if (page.nextPageToken === undefined || page.nextPageToken === "") break;
    if (typeof page.nextPageToken !== "string" || pageTokens.has(page.nextPageToken) ||
        pageTokens.size >= 3) throw new ProviderError("error");
    pageToken = page.nextPageToken;
    pageTokens.add(pageToken);
  }
  const days = new Map<string,Daily>();
  for (const [start, count] of buckets) {
    const date = new Date(start+istMs);
    const day = date.toISOString().slice(0,10);
    const minute = date.getUTCHours()*60+date.getUTCMinutes();
    const total = days.get(day) ?? {day,total:0,morning:null,night:null};
    total.total += count;
    if (total.total > 2147483647) throw new ProviderError("error");
    if (minute >= 390 && minute < 480) total.morning = (total.morning ?? 0) + count;
    if (minute >= 1380) total.night = (total.night ?? 0) + count;
    days.set(day,total);
  }
  return [...days.values()];
}
