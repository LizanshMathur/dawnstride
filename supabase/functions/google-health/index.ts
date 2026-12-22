import {handler, loadConfig} from "./handler.ts";

const app = loadConfig((name) => Deno.env.get(name)).then(handler).catch(() => null);
Deno.serve(async (req) => {
  const ready = await app;
  if (!ready) return Response.json({status:"error"},{status:503,headers:{"Cache-Control":"no-store"}});
  return ready(req);
});
