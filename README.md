# DawnStride

DawnStride is a PWA for a personal 120-day walking and morning photo challenge. Cloudflare Workers serves [dawnstride.in](https://dawnstride.in). Supabase handles sign-in, challenge data, private photos and optional Google Health imports.

The public homepage at `/` has an illustrated journey preview, gift-card milestones and phone installation guidance. Sign in at `/app#daily` with a six-digit email code, then start or continue your challenge at `/dashboard`. The installed PWA opens `/dashboard`. Both the homepage and app simulations keep preview progress in the browser. Existing root app links and `/dashboard.html` remain usable.

## Local development

Run `bash build.sh`, then start a local server with `npx wrangler dev --local`. Wrangler serves the clean legal routes, such as `/privacy` and `/terms`, the same way Cloudflare does. The build places only approved assets in `public/`. The site uses the existing public Supabase client configuration, so use the mocked tests for member flows without contacting the live project.

## Product rules

- Members choose when to start. Supabase sets Day 1 to today before 6:35 AM IST and tomorrow from 6:35 AM onward. Day 120 is 119 calendar days after Day 1. A new cycle resets personal cycle totals and streak while retaining lifetime XP and prior cycles.
- Photo check-in runs from 6:30 AM inclusive to 6:35 AM exclusive IST. A distinct accepted day earns 50 XP. Pending and rejected photos earn no XP. The privacy maintenance job removes eligible photo files after 72 hours and keeps the latest ten available approved photos per member. File removal preserves check-in history and XP.
- Morning step windows are 6:30–8:00 AM IST. Night windows are 11:00 PM–midnight IST. Openings are inclusive and closings exclusive. A cycle reconciles for seven full IST dates after Day 120 ends.
- Reward version 1 includes Days 10, 30, 45, 60, 70, 80, 90, 98, 105, 113 and 120. Each milestone has a fixed date, approved-photo requirement and verified-step threshold. Google Health imports remain provisional. Gift-card claims and payments are disabled.
- Members can edit their profile, disconnect Google Health and delete their account in the avatar menu. Account deletion requires typing `DELETE` and an active email OTP session authenticated within the previous ten minutes.

## Verification

```bash
test_deps="$(mktemp -d)"
npm install --prefix "$test_deps" @electric-sql/pglite@0.6.3 playwright-core@1.66.1
bash build.sh
DAWNSTRIDE_TEST_DEPS="$test_deps" node --test tests/database/*.test.cjs tests/browser/*.test.cjs
deno check supabase/functions/google-health/index.ts
deno test tests/backend/
```

Set `DAWNSTRIDE_CHROME` to the path to a compatible Chromium browser if Chrome is installed elsewhere. The SQL tests use isolated PostgreSQL fixtures, browser requests use mocks, and backend tests exercise the Edge handler with mocked Auth, Storage and Google responses.

- [Architecture and source tree](docs/architecture.md)
- [Staging and production procedure](docs/deployment.md)
- [Homepage release, verification and rollback](docs/homepage-release.md)
- [Privacy release and verification limits](docs/privacy-release.md)
- [Changelog](docs/changelog.md)
