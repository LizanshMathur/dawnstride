# DawnStride project context

The premium homepage release is tracked in [homepage release notes](docs/homepage-release.md). The privacy and Google Health code is already in Git history on main. The homepage release does not require reapplying migrations, replacing the Edge Function or changing maintenance scheduling. Consult the privacy runbook for those separate operational checks.

## Approved experience

The root is the supplied sunrise and night homepage with its own 120-day simulation, photo guide, version 1 reward preview, founder section and install guide. The original homepage sunrise crest is the permanent DawnStride logo. The [brand guidelines](docs/BRAND_GUIDELINES.md) identify the exact master SVG, colors and platform exports. The guest app at `/app` and member dashboard at `/dashboard` share the panoramic track, two-legged runner, dots, gifts and XP renderer. The interfaces share the saved theme. The guest Day 24 example and all journey replays are illustrative. The app replay increments 50 preview XP per simulated day and restores the underlying display when stopped or completed. The homepage replay runs independently of the app.

## Current rules

- Members start individual 120-day cycles on the server's IST date. The daily check-in window is 6:30–6:35 AM IST. Each distinct accepted photo day earns 50 lifetime XP. Personal cycles reconcile for seven full dates after Day 120.
- A scheduled maintenance worker targets check-in photos aged at least 72 hours and exempts each member's ten latest available approved photos. Photo deletion preserves the review and XP history. The actual schedule requires operator setup after staging.
- Permanent self-service deletion requires a fresh email OTP in the active session, an exact typed confirmation and a server-side job. The job blocks new writes, disconnects Google Health, removes files from both private buckets, then hard-deletes Auth and cascades the corresponding member records.
- Google Health v4 imports steps for allowlisted testers after explicit consent and OAuth with PKCE. The `all-sources` rollup reconciles phone and wearable steps, synced app records and manually logged steps in the existing 30-minute IST buckets. Activity is provisional and stored separately from the verified ledger. Claims, payments and advertising use stay disabled. Sync error diagnostics contain only the stage, status and provider HTTP status when available.
- Successful Google Health syncs replace the imported daily snapshots in the authorized range and calculate the latest cycle's provisional window total in PostgreSQL. Activity shows the latest 30 imported dates, including total, morning, night and window steps. Today’s main summary gives the member ledger precedence. Google Health totals are independent of verified challenge and reward totals, and disconnect removes the imported history.
- Privacy and terms set no DawnStride-specific minimum age. Child-privacy safeguards and any required guardian consent remain prerequisites where applicable.

## Repository and hosting

[Architecture](docs/architecture.md) documents the source locations. Build with `bash build.sh` and serve the flat `public/` output with Cloudflare Workers. The PWA keeps the root identity and scope and launches at `/dashboard`. Old standalone root launches also go to the dashboard. Legacy root application anchors forward to `/app` with their query parameters. The site keeps the existing Google Health callback and Storage contracts.

## Verification

The 44-file build, nine Node checks including browser and PostgreSQL fixtures, and eight Deno tests passed locally. Chromium covered homepage and app interactions, mocked OTP and app reopening, and legacy links and Google Health return handling. Local Wrangler served the public and application routes, preserved OAuth query parameters and rejected private source and configuration paths. Physical Android and iPhone installation and live authenticated flows remain separate verification. See the [homepage release notes](docs/homepage-release.md) and [privacy release notes](docs/privacy-release.md).

For the phone-step update, the 44-file build, nine Node checks, Edge Function type-check and nine Deno tests passed. The fixtures cover phone and wearable imports, reconciled overlap, empty responses, expired tokens, sanitized logs, and verified reward separation. Live verification with a phone-only Google Health account is pending the [manual release](docs/deployment.md#google-health-phone-step-update).

For the official crest release, the 50-file build, nine Node checks, Edge Function type-check and nine Deno tests passed. The production SVG matches the original homepage viewBox and paths exactly. Chromium checked the existing install and authentication flows, branded surfaces and the maskable icon’s circular safe area. It reported no installability errors. Physical Android and iOS icon refresh was outside local verification.

For provisional window progress and history, the 44-file build, nine Node checks, Edge Function type-check and nine Deno tests passed. PostgreSQL fixtures cover repeat syncs, corrections, missing windows, the 30-date history limit, access controls, disconnect and verified reward separation. Chromium checked the history on a narrow viewport in both themes. A read-only production audit on 29 December 2026 verified all three step-history function definitions and their grants. Its ledger entry and live account checks are pending.

The combined crest and step-history release passed the 50-file build, nine Node checks, Edge Function type-check and nine Deno tests on the merged tree.

The [migration reconciliation](docs/MIGRATION_STATUS.md) verified the schema effects of all six original files. Three versions were missing from the live ledger and three used alternate timestamps with identical stored SQL. The privacy maintenance extension migration was recovered locally under its existing production version. Its scheduled job is active. Production ledger repair remains pending owner approval.
