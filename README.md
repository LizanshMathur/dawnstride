# DawnStride

DawnStride is a 120-day walking and morning photo challenge. The [website](https://dawnstride.in) uses Cloudflare Workers for static hosting and Supabase for email OTP, private photos and member data. The public page illustrates a sample journey. Members start their own cycle explicitly.

## Preview locally

Run `bash build.sh`, then `python3 -m http.server 4173 --directory public`. Open [the local preview](http://localhost:4173). The website build includes the existing public Supabase configuration, so use the automated suite below for member testing without contacting the live project.

## Challenge rules

- A cycle begins on the date the member confirms, as calculated by Supabase in Asia/Kolkata. Starting at or after 6:35 AM IST schedules Day 1 for the following morning. Day 120 is 119 calendar days after Day 1. A new cycle starts with zero qualifying steps and zero approved photo days.
- Photo check-in stays open from 6:30 AM inclusive to 6:35 AM exclusive. Reviewers still mark photos `accepted` or `rejected` in `dawnstride_check_ins`. An accepted day earns 50 lifetime XP. Cumulative accepted days and consecutive in-cycle photo days are counted separately.
- Qualifying step windows are 6:30–8:00 AM and 11:00 PM–midnight IST. Opening times are inclusive and closing times exclusive. Overnight activity from midnight belongs to the new calendar date. The 10,000-step figure is an average goal.
- Reward version 1 has milestones on Days 10, 30, 45, 60, 70, 80, 90, 98, 105, 113 and 120. Each requires its calendar date, 10,000 verified qualifying steps per milestone day and the same number of distinct accepted photo days as the milestone day. Requirements can be met later without moving the calendar. Claiming keeps cumulative progress intact.
- The active cycle ends at midnight after Day 120. The next seven IST dates are available for late synchronization and review of photos or steps from the old cycle. A cycle ending May 29 reconciles through June 5 and settles at 12:00 AM IST on June 6. Settlement is idempotent and runs on the first relevant read, write or review at or after the cutoff. Historical totals and claims remain available from the Rewards calendar. Later photo corrections still update lifetime photo history and XP. Earned rewards remain available after settlement when claims are enabled.

## Stage and deploy

1. Test in a staging Supabase project. In a **fresh staging project**, create the private `dawnstride-check-ins` bucket with a 3 MB limit and JPEG MIME type and apply `202612200001_check_ins.sql` once. In the existing DawnStride project, confirm the check-in table, bucket and `dawnstride_today()` are present. Keep the existing schema, OTP templates and Resend setup.
2. Apply [the new migration](20261221135705_personal_challenges.sql) once through Supabase SQL Editor or the project's migration workflow. It creates the private `dawnstride-avatars` bucket, profile table, reward definitions and RPCs. Leave `dawnstride_private` outside the Data API exposed schema list and leave reward claims disabled. [Supabase database functions](https://supabase.com/docs/guides/database/functions) · [Storage access control](https://supabase.com/docs/guides/storage/security/access-control).
3. Verify with two staging accounts. Check independent start dates, owner-only profile access and avatar removal, a real six-digit OTP and persistent session, and an in-window photo upload plus review. Test the website in light and dark modes. Check that signed-in Rewards shows claims paused.
4. Apply the same new migration to the existing production Supabase project before publishing the website files. Upload the ZIP contents to the repository root on the branch connected to Cloudflare, keeping the files at the repository root. Cloudflare builds with `bash build.sh` and deploys the generated Wrangler configuration. Only the 16 allowlisted assets under `public/` are served. Inspect the GitHub and Cloudflare build results, then repeat the sign-in, profile and check-in smoke tests on the production hostname.
5. For a frontend rollback, redeploy the previous web revision through Cloudflare or revert the website files. Retain the additive migration and member data. Keep the project secret and service-role credentials on trusted servers.

## Step sync and native work

The browser displays server-synced aggregates and cannot collect reliable background steps. It sends zero step totals. The website can be bundled as Capacitor's `webDir` from the generated `public/` folder. The bridge in `challenge.js` expects a local plugin called `DawnStrideSteps` on iOS and Android. Its `status()`, `requestPermissions()` and `sync({accessToken})` methods return a status string via `{state}`. Forward the current member access token only to the trusted intake service and keep it out of the offline queue. Supported states cover ready, permissions, no data, offline, unsupported and error. [Capacitor local plugin guide](https://capacitorjs.com/docs/v8/plugins/creating-plugins).

| Platform | Integration to verify on devices |
|---|---|
| iOS | Query the exact periods through Core Motion for recent device steps. Add HealthKit step-read access if cross-device history is needed. Pick one canonical provider per day. Filter user-entered records when metadata is available. HealthKit can return no readable samples when access is denied, so show an ambiguous no-data state. Core Motion offers up to seven days of cached history. [Core Motion history](https://developer.apple.com/documentation/coremotion/cmpedometer/querypedometerdata(from:to:withhandler:)) · [HealthKit authorization](https://developer.apple.com/documentation/healthkit/authorizing-access-to-health-data) · [User-entered metadata](https://developer.apple.com/documentation/healthkit/hkmetadatakeywasuserentered). |
| Android | Ask for Health Connect step-read access. Check source and recording method before using data. Use Health Connect's deduplication where the returned data can be attributed to an allowed source and time window. Evaluate timestamped step detector events or a supported counter fallback. A cumulative delta spanning a cutoff or reboot requires finer-grained evidence before it can qualify. [Health Connect aggregation](https://developer.android.com/health-and-fitness/health-connect/aggregate-data) · [Recording metadata](https://developer.android.com/health-and-fitness/health-connect/metadata) · [Android sensor API](https://developer.android.com/reference/android/hardware/Sensor#TYPE_STEP_COUNTER). |

Native work still requires the Swift and Android plugins, signed device builds, a bundled Supabase client for the offline app shell, and a trusted intake service that binds the session to the account, installation and allowed data source. Cut each query at the supplied IST bounds before aggregation. For samples that straddle a boundary, use the provider's finer-grained evidence to attribute steps or exclude the ambiguous contribution from qualifying totals. Preserve daily totals independently. Use foreground refresh and bounded deferred retries on reconnect, keep a per-account durable queue of unsent daily snapshots, clear it on account change, and re-query recent dates for late records and corrections. Account for clock changes, timezone changes, reboots, revocation and overlapping feeds on physical devices.

The trusted intake service calls `dawnstride_record_steps` with one replacement snapshot per account and IST date, an installation ID, source, monotonic revision and exclusive UTC observation end. The service must validate native provenance and the window counts before setting trust or review flags. The database rejects impossible observation periods and outdated revisions, and it stores one source and installation for each date to prevent additive double counting. Stable-day retries from another device return a source conflict. Plan an explicit verified source migration for a device replacement on an already-synced day. Outside a settled cycle, daily records are accepted for up to 30 IST dates of lookback. Flagged rows stay out of trusted totals, and only reviewed, verified window steps count for a cycle. Daily and lifetime tracked totals can include reported data.

Keep the intake service off until real devices validate attribution, overlaps and retries. Keep claim submission disabled until the verification and authorized review processes pass end-to-end tests. The server review RPC enforces claim transitions, and no paid provider is integrated.

## Tests

The SQL tests run migrations in an in-process PostgreSQL engine with Supabase auth and Storage fixtures. The Chromium test intercepts every external network request and exercises the built website with mocked Supabase responses.

```bash
test_deps="$(mktemp -d)"
npm install --prefix "$test_deps" @electric-sql/pglite@0.6.3 playwright-core@1.66.1
bash build.sh
DAWNSTRIDE_TEST_DEPS="$test_deps" node --test *.test.cjs
```

Set `DAWNSTRIDE_CHROME` to a compatible Chromium executable if Chrome is installed elsewhere. The suites cover the IST calendar, step boundaries, 5,000 + 15,000 step accumulation, duplicate suppression, reward gates and review states, cycle settlement, row ownership, preview and member screens, OTP/session, photos, profile editing, calendar, search and motion. Live Supabase Storage and OTP, real sensor attribution and production deployment need separate verification.
