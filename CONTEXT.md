# DawnStride project context

Last updated 21 December 2026. The personal challenge and profile update is prepared for manual GitHub upload. Staging, production migration and deployment are unconfirmed.

## Approved experience

The [dashboard prototype](https://dawnstride-track.sandy-bow-0910.chatgpt.site) and checked-in landscape guide the design. The root preview and authenticated dashboard use the same panoramic track, two-legged runner, dots, gift art, theme switch, XP and interaction code. Smaller gifts join the main markers on the track. The public Day 24 example and journey replay are illustrative. Guests can explore Activity, Rewards, the installation guide and shoe-based photo guide before signing in.

## Current rules

- Members start an individual 120-day cycle in IST. Supabase proposes today until 6:35 AM and the following day from 6:35 AM onward. The cycle dates and reward configuration version are persisted. The runner reflects the cycle day. A new cycle resets the runner, streak and cycle totals, with lifetime XP and historical calendars still available.
- Photo check-ins retain the 6:30–6:35 AM IST window, private uploads and manual review. Each distinct accepted day earns 50 lifetime XP. A missed or rejected day breaks the cycle streak. Pending and rejected photos contribute zero approved days.
- Rewards use cumulative verified steps from 6:30–8:00 AM and 11:00 PM–midnight IST, cumulative approved photo days and fixed milestone dates. The old longest-streak eligibility rule is retired. Real claims ship disabled. After Day 120 closes, seven full IST dates allow reconciliation before cycle totals freeze and any unmet rewards expire.
- The website displays synced activity. Core Motion, HealthKit, Health Connect and Android sensors require device-backed plugins and a trusted intake service. The private step table stores daily aggregate versions from a single source per account per date. Verified steps and approved days are checked server-side before claims advance.
- Members can edit their display name and a private compressed JPEG avatar without changing their email or recreating their account.

## Code and hosting

- Local branch at start was clean `main` at `21a23c5`. The private repository is [LizanshMathur/dawnstride](https://github.com/LizanshMathur/dawnstride). Cloudflare serves [dawnstride.in](https://dawnstride.in) and the Workers URL. GitHub Pages is unused.
- `index.html` and `site.js` own the preview and sign-in presentation. `dashboard.html`, `member.js`, `challenge.js` and `profile.js` own member sessions, server progress and editors. `check-in.js` shares OTP and JPEG preparation. `app.js`, `motion.js`, `state.js` and `dashboard.css` are shared render and interaction code.
- Apply `20261221135705_personal_challenges.sql` after the existing photo migration. Keep the original Supabase project, private photo bucket and RPC. The new progress tables and privileged implementations live in the unexposed `dawnstride_private` schema.
- `build.sh` copies the explicitly listed browser assets into `public/` and generates the Wrangler config. Cloudflare deploys from that directory. SQL, docs and automated tests stay in GitHub.

## Verification and handoff

The build and both automated suites passed. PGlite exercised both migrations with synthetic Auth and Storage schemas. Mocked Chromium covered desktop and 340px mobile layouts, theme persistence, journey replay, OTP and session restore, photo review, profile changes, and offline and permission states through a stub native bridge. Native release work is pending physical iOS and Android devices, both plugins, and an authenticated verifier. Live Supabase policies, email delivery, phone uploads and Cloudflare deployment remain unverified. See [README.md](README.md) for staging, production and rollback steps.
