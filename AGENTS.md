# DawnStride engineering instructions

## Start here

Read CONTEXT.md and the current files for the requested change. Check the branch and any local edits before changing files. If the latest user request changes an earlier decision, follow the latest request and update the decision in CONTEXT.md. Treat credentials, private photos and sample member data as sensitive. Keep them out of docs, screenshots and commits.

## Consult the local knowledge graph

- Before modifying existing functionality, query the local graph with `graphify query "<feature or symbol>"` to locate entry points, callers, and relevant tests. Verify each relevant relationship in the current source before editing.
- If the graph is missing, create it from the repository root with `graphify extract . --code-only`. If the relevant sources changed since the last scan, refresh it with `graphify update .` before relying on it. If Graphify is unavailable, trace the same paths directly through the source and tests.
- To set up the optional local tool, run `uv tool install 'graphifyy[sql]==0.9.132'`. Keep Git ignore handling enabled and index repository source only. Keep credentials, private photos, member data, and database exports out of the graph. Keep all Graphify output local under `graphify-out/`.
- Run Graphify manually during development. Keep it out of Git hooks, CI, the Cloudflare build, public assets, and runtime dependencies.

## Preserve the approved experience

- The website root is the illustrated sunrise and night homepage. Keep its journey, reward preview, photo guide, founder section, FAQ, installation guide and sign-in entry points.
- The guest app at `/app` and the member dashboard at `/dashboard` share the illustrated mountain track, dots, two-legged runner, gift markers, visible XP and theme preference. Preserve old root app anchors, dashboard URLs and OAuth return parameters.
- Keep sign-in and six-digit verification visually consistent with that landscape. Keep the shoe-based photo example inside the guide. Do not restore the old shoe landing page.
- Keep the preview clearly labeled. Sample calendar entries, XP and tour progress belong only in the browser preview. Never send them to the database.
- Keep touch, keyboard and reduced-motion support. Keep sign-in, status and install guidance accessible on narrow phones.
- Reuse app.js, dashboard.css, motion.js and state.js. When editing their DOM dependencies, check both app.html and dashboard.html. Keep script order and selectors in sync. The homepage replay runs independently of Supabase.

## Work safely

- Preserve the existing Supabase project, email OTP, persistent sessions, sign-out, private storage, row-level security, and server-controlled IST check-in window.
- Keep privileged credentials out of client code. Only a public client key belongs there. Use the existing policy and RPC contract. Do not re-run the initial migration for a frontend change.
- Use the server's IST dates and versioned reward definitions for personal 120-day cycles. End Day 120 at IST midnight and preserve the seven-day reconciliation period, private history and lifetime totals.
- Keep the PWA identity and scope at the origin root and use `/dashboard` as the start URL. Keep manual iOS and Android install guidance. Use the restricted Google Health beta integration for provisional wearable steps. The browser sends no step totals and receives no Google credentials.
- Keep progress tables and privileged handlers in the unexposed `dawnstride_private` schema. Keep Google Health imports separate from the verified ledger. Keep gift-card claims and payments disabled.
- Require the beta allowlist, PKCE, one-time expiring state, and the initiating session's tab proof for Google OAuth. Disconnect removes local imports and credentials. Keep health data out of advertising and financial rewards.
- Keep display names rendered as text and avatars in owner-only storage. Strip image metadata by re-encoding and clean up replaced objects after a successful profile update.
- Keep production and preview data separate. Exercise automated tests with mocked network responses. A successful build alone does not verify live sign-in, private data or photo uploads.
- The owner prefers a downloadable ZIP for manual GitHub upload. Keep patch files at the archive root and list exactly what changes. Do not push or deploy unless requested. Keep unrelated repository files intact.
- Put authored pages, scripts, styles and assets under `src/`. Keep all existing public URL basenames in the `build.sh` allowlist. Commit the root Wrangler configuration and keep generated `public/` out of Git.
- Keep SQL versions and contents intact under `supabase/migrations/`. Add a new migration for corrections. Use `tests/database/`, `tests/browser/` and `tests/backend/` for verification.
- Keep private photo removal on the Storage API. Preserve the latest ten available approved photos, apply the 72-hour cutoff to other photos, and retain history and XP. Permanent self-service deletion requires a fresh active OTP session, typed confirmation and safe retry before hard Auth deletion.
- Keep the privacy maintenance secret separate from Google and Supabase credentials. Treat the legal pages and retention schedule as a coordinated release. Validate the staging runbook before enabling automatic deletion.

## Before handoff

1. Compare signed-out and signed-in screens in light and dark themes, including a narrow mobile viewport.
2. Check the replay, gift milestones, streak, XP, calendar, photo guide, search, install guide and theme persistence.
3. Test OTP completion, reopening the app, sign-out and a new account starting with zero XP. Confirm closing the login dialog does not add sample progress.
4. For check-in changes test closed, open, pending, approved, rejected and duplicate states, previous streaks and connection failures.
5. Run the local database and Chromium test suites in README.md when changing cycle, profile, step or reward behavior.
6. Update CONTEXT.md with important changes, actual verification and remaining work. Distinguish a prepared ZIP from a deployed release.
