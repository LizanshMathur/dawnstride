# DawnStride project context

Last updated 22 December 2026. The personal challenge and profile files are on GitHub main at `cadfead`. Production migrations and deployment are unconfirmed. The Google Health work is local on `feature/google-health`.

## Approved experience

The [dashboard prototype](https://dawnstride-track.sandy-bow-0910.chatgpt.site) and checked-in landscape guide the design. The root preview and authenticated dashboard use the same panoramic track, two-legged runner, dots, gift art, theme switch, XP and interaction code. Smaller gifts join the main markers on the track. The public Day 24 example and journey replay are illustrative. Guests can explore Activity, Rewards, the installation guide and shoe-based photo guide before signing in.

## Current rules

- Members start an individual 120-day cycle in IST. Supabase proposes today until 6:35 AM and the following day from 6:35 AM onward. The cycle dates and reward configuration version are persisted. The runner reflects the cycle day. A new cycle resets the runner, streak and cycle totals, with lifetime XP and historical calendars still available.
- Photo check-ins retain the 6:30–6:35 AM IST window, private uploads and manual review. Each distinct accepted day earns 50 lifetime XP. A missed or rejected day breaks the cycle streak. Pending and rejected photos contribute zero approved days.
- Rewards use cumulative verified steps from 6:30–8:00 AM and 11:00 PM–midnight IST, cumulative approved photo days and fixed milestone dates. The old longest-streak eligibility rule is retired. Real claims ship disabled. After Day 120 closes, seven full IST dates allow reconciliation before cycle totals freeze and any unmet rewards expire.
- The PWA imports Google Health v4 wearable rollups for authorized beta testers. User-triggered refresh rechecks up to 30 IST dates across active and reconciling cycles. Source-filtered imports stay provisional in a private ledger. The existing verified ledger takes precedence per date and alone feeds reward steps.
- Google OAuth uses authorization code with PKCE, a ten-minute one-time state, tab proof and encrypted server-side credentials. The Google identity endpoint checks that the account has a Health profile and prevents the same Health account from linking to multiple DawnStride accounts.
- Members can edit their display name and a private compressed JPEG avatar without changing their email or recreating their account.

## Code and hosting

- Local branch at start was clean `main` at `21a23c5`. The private repository is [LizanshMathur/dawnstride](https://github.com/LizanshMathur/dawnstride). Cloudflare serves [dawnstride.in](https://dawnstride.in) and the Workers URL. GitHub Pages is unused.
- `index.html` and `site.js` own the preview and sign-in presentation. `dashboard.html`, `member.js`, `challenge.js` and `profile.js` own member sessions, server progress and editors. `check-in.js` shares OTP and JPEG preparation. `app.js`, `motion.js`, `state.js` and `dashboard.css` are shared render and interaction code.
- Apply `20261221135705_personal_challenges.sql` after the existing photo migration. Keep the original Supabase project, private photo bucket and RPC. The new progress tables and privileged implementations live in the unexposed `dawnstride_private` schema.
- `20261222080857_google_health.sql` adds the beta allowlist, OAuth and import records and enforces the claims pause. `supabase/functions/google-health` contains the server integration. `google-health.js` contains the PWA controls.
- `build.sh` copies the explicitly listed browser assets into `public/` and generates the Wrangler config. Cloudflare deploys from that directory. SQL, docs and automated tests stay in GitHub.

## Verification and handoff

The build, PGlite, mocked Chromium and Deno Edge Function tests passed locally. Tests exercised the two ledgers, IST boundaries, account isolation, duplicate sync, OAuth binding and replay, and connection UI. Real Google consent through DawnStride, Supabase gateway and Storage behavior, deployment, managed log handling and app verification require staging. The owner previously verified Google API access independently. See [README.md](README.md) for configuration and rollout.
