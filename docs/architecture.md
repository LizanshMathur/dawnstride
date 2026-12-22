# Architecture

```text
.
├── AGENTS.md, CONTEXT.md, README.md
├── .env.example, .gitignore
├── build.sh, wrangler.jsonc
├── src/
│   ├── pages/                   index, dashboard, privacy and terms
│   ├── js/
│   │   ├── core/                application state, dashboard model and rendering
│   │   ├── features/            check-in, member session, challenge, profile, Google Health, privacy
│   │   └── ui/                  track motion, interactions and public-page controls
│   ├── css/                    shared dashboard, public page and legal styles
│   ├── assets/
│   │   ├── icons/              DawnStride mark and install icon
│   │   └── images/             illustrated landscape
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

The browser uses small deferred scripts. The public page loads the core renderer, motion and state before preview controls. Its sign-in handlers initialize after the Supabase client loads. The dashboard loads Supabase and shared check-in utilities, then the renderer, motion and state. Challenge, profile, Google Health and privacy controls load before the member session starts applying server snapshots. Both routes share the landscape, animation and theme code.

`build.sh` copies explicitly named source files into `public/` by basename. Source reorganization keeps browser assets at their established URLs, including `/dashboard.html`, `/check-in.js`, `/dashboard.css`, `/valley.png` and `/manifest.webmanifest`. Wrangler's existing HTML routing behavior serves `/dashboard` and the new `/privacy` and `/terms` routes. The manifest still uses root-relative install scope and start URLs via `./`. Cloudflare uses `bash build.sh` and `npx wrangler deploy`.

## Backend

Supabase Auth provides email OTP sessions. Owner-scoped data and private Storage are protected by restrictive policies when deletion starts. The app's verified challenge and reward ledger lives in `dawnstride_private`. Optional Google Health data is separately aggregated from wearable rollups for an allowlisted account. Imports are provisional and excluded from verified reward totals. The Edge Function retains the existing `/functions/v1/google-health` endpoint and `/callback` path.

The same Edge handler exposes a server-only `/maintenance` path using an independent key. The privacy worker selects expired private photos, removes them through the Storage API, and preserves check-in records. Permanent account deletion additionally checks fresh OTP, authenticated ownership, an active Auth session and the typed confirmation. Retriable jobs reserve a five-minute lease, revoke the Google connection where possible, remove private check-in and avatar files, then hard-delete Auth so the member's application rows cascade. Browser users cannot call the internal job RPCs.
