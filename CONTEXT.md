# DawnStride project context

The privacy update is prepared on `feature/privacy-controls`, based on GitHub main at `6aa57f1` with Google Health already integrated. The privacy controls, production migrations and scheduled maintenance have not been deployed.

## Approved experience

The [dashboard prototype](https://dawnstride-track.sandy-bow-0910.chatgpt.site) and checked-in landscape guide the design. The root preview and authenticated dashboard use the same panoramic track, two-legged runner, dots, gift art, theme switch, XP and interaction code. Smaller gifts join the main markers on the track. The public Day 24 example and journey replay are illustrative. Guests can explore Activity, Rewards, the installation guide and shoe-based photo guide before signing in. Play Journey labels simulated XP, streak and milestones in both views, awards 50 preview XP per simulated day, and restores the underlying display when stopped or completed. Preview progress is never sent to Supabase.

## Current rules

- Members start individual 120-day cycles on the server's IST date. The daily check-in window is 6:30–6:35 AM IST. Each distinct accepted photo day earns 50 lifetime XP. Personal cycles reconcile for seven full dates after Day 120.
- A scheduled maintenance worker targets check-in photos aged at least 72 hours and exempts each member's ten latest available approved photos. Photo deletion preserves the review and XP history. The actual schedule requires operator setup after staging.
- Permanent self-service deletion requires a fresh email OTP in the active session, an exact typed confirmation and a server-side job. The job blocks new writes, disconnects Google Health, removes files from both private buckets, then hard-deletes Auth and cascades the corresponding member records.
- Google Health v4 imports steps for allowlisted testers after explicit consent and OAuth with PKCE. Activity is provisional and stored separately from the verified ledger. Claims, payments and advertising use stay disabled.
- Privacy and terms set no DawnStride-specific minimum age. Child-privacy safeguards and any required guardian consent remain prerequisites where applicable.

## Repository and hosting

[Architecture](docs/architecture.md) documents the new source locations. Build with `bash build.sh` and serve the flat `public/` output with Cloudflare Workers. Browser paths, PWA scope, Google callback and Storage buckets are preserved. Original SQL migrations and the archive migration were moved unchanged. The deletion safety migration is additive. The [deployment guide](docs/deployment.md) lists the order and avoids modifying remote migration history.

## Verification

The 21-asset build, six Node tests, including both journey regressions, and eight Deno tests passed locally. PostgreSQL and Chromium covered challenge behavior, Google Health, retention, ownership, OTP, retry and deletion. Local Wrangler served the legal routes and legacy dashboard URLs, preserved OAuth return parameters, and rejected private source and configuration paths. Live Supabase, scheduled Cron execution, installed-PWA OAuth and actual provider deletion remain staging checks. See the [privacy release notes](docs/privacy-release.md) for remaining risks.
