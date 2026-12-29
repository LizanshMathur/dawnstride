# Architecture

```text
.
├── AGENTS.md, CONTEXT.md, README.md
├── .env.example, .gitignore
├── build.sh, wrangler.jsonc
├── src/
│   ├── pages/                   index (homepage), app, dashboard, privacy and terms
│   ├── js/
│   │   ├── core/                application state, dashboard model and rendering
│   │   ├── features/            check-in, member session, challenge, profile, Google Health, privacy
│   │   └── ui/                  track motion, app preview, homepage and shared install controls
│   ├── css/                    homepage, shared dashboard, app preview and legal styles
│   ├── assets/
│   │   ├── icons/              DawnStride mark and install icon
│   │   ├── images/             illustrated dashboard landscape
│   │   └── homepage/           supplied artwork, fonts, QR, animation bundle and licenses
│   └── manifest.webmanifest
├── supabase/
│   ├── config.toml
│   ├── migrations/             versioned SQL in application order
│   └── functions/
│       └── google-health/      Edge entry point, OAuth handler, API client and privacy worker
├── tests/
│   ├── database/               PostgreSQL fixtures, authorization and retention
│   ├── browser/                Chromium flows and static build checks
│   └── backend/                Deno Edge, OAuth and privacy tests
├── docs/                       architecture, deployment, release and changelog
└── public/                     generated flat Cloudflare asset directory
```

## Browser and hosting

The root homepage loads its supplied artwork, fonts and journey replay with local assets. It links to the guest app for sign-in and shares the install prompt handler and stored theme preference with the app. Its replay and reward preview operate entirely in the browser. The guest app loads the core renderer, motion and state before preview controls. Its sign-in handlers initialize after the Supabase client loads. The dashboard loads Supabase and shared check-in utilities, then the renderer, motion and state. Challenge, profile, Google Health and privacy controls load before the member session starts applying server snapshots. The guest app and member dashboard share the landscape and renderer.

`build.sh` copies explicitly named source files into `public/` by basename. Wrangler serves `/app`, `/dashboard`, `/privacy` and `/terms` using its existing HTML routing. The root forwards legacy application fragments to `/app` with the query intact. Marketing rewards use `/#gift-cards`. The manifest retains its root identity and scope and opens `/dashboard`. Old standalone shortcuts pointing at the root also go to the dashboard. The Edge Function still returns through `/dashboard.html` with the Google Health status in the query. Cloudflare uses `bash build.sh` and `npx wrangler deploy`.

## Backend

Supabase Auth provides email OTP sessions. Owner-scoped data and private Storage are protected by restrictive policies when deletion starts. The app's verified challenge and reward ledger lives in `dawnstride_private`. For allowlisted accounts, the Edge Function reads reconciled Google Health rollups across supported step sources. Imports are provisional and excluded from verified reward totals. The Edge Function retains the existing `/functions/v1/google-health` endpoint and `/callback` path.

Google Health data points can carry an optional `dataSource.recordingMethod`, including `MANUAL`, device-measured methods and `UNKNOWN`. App and device metadata may be missing. The `all-sources` step rollup provides reconciled bucket totals without per-record provenance, so DawnStride uses those totals for time-window tracking and keeps physical verification in the separate verified ledger. DawnStride stores only daily aggregates for this feature. [Google Health data source reference](https://developers.google.com/health/reference/rest/v4/users.dataTypes.dataPoints#DataSource) · [Google Health rollup response](https://developers.google.com/health/reference/rest/v4/users.dataTypes.dataPoints/rollUp#RollupDataPoint).

Each successful sync replaces the imported daily rows in its authorized range and computes the provisional sum for the latest cycle. The member challenge RPC uses the same calculation and includes the 30 most recent imported dates for Activity. The main daily summary displays the verified ledger when it has a record, and Google Health history shows imported values separately. Disconnect cascades to the imported rows.

The same Edge handler exposes a server-only `/maintenance` path using an independent key. The privacy worker selects expired private photos, removes them through the Storage API, and preserves check-in records. Permanent account deletion additionally checks fresh OTP, authenticated ownership, an active Auth session and the typed confirmation. Retriable jobs reserve a five-minute lease, revoke the Google connection where possible, remove private check-in and avatar files, then hard-delete Auth so the member's application rows cascade. Browser users cannot call the internal job RPCs.
