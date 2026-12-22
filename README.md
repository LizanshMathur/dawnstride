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
2. Apply [the personal challenge migration](20261221135705_personal_challenges.sql) once through Supabase SQL Editor or the project's migration workflow. It creates the private `dawnstride-avatars` bucket, profile table, reward definitions and RPCs. Leave `dawnstride_private` outside the Data API exposed schema list and leave reward claims disabled. [Supabase database functions](https://supabase.com/docs/guides/database/functions) · [Storage access control](https://supabase.com/docs/guides/storage/security/access-control).
3. Verify with two staging accounts. Check independent start dates, owner-only profile access and avatar removal, a real six-digit OTP and persistent session, and an in-window photo upload plus review. Test the website in light and dark modes. Check that signed-in Rewards shows claims paused.
4. Apply the same new migration to the existing production Supabase project before publishing the website files. Upload the ZIP contents to the repository root on the branch connected to Cloudflare, keeping the files at the repository root. Cloudflare builds with `bash build.sh` and deploys the generated Wrangler configuration. Only the allowlisted assets under `public/` are served. Inspect the GitHub and Cloudflare build results, then repeat the sign-in, profile and check-in smoke tests on the production hostname.
5. For a frontend rollback, redeploy the previous web revision through Cloudflare or revert the website files. Retain the additive migration and member data. Keep the project secret and service-role credentials on trusted servers.

## Google Health beta

Use **avatar menu → Connect Google Health**. DawnStride asks for the activity and fitness read-only scope and uses only step data from supported Google and Fitbit wearables. Members can reconnect, refresh, or disconnect and delete their imports. If Google authorization is revoked, DawnStride drops the unusable refresh token and prompts for reconnection. Members can delete their imports by disconnecting even after beta access is removed.

The Edge Function calls Google Health `users/me/identity` when linking and the v4 `steps/dataPoints:rollUp` endpoint on manual refresh. Rollups use `users/me/dataSourceFamilies/google-wearables`, which excludes manually logged entries and reconciles overlapping records. Thirty-minute closed-open buckets align with IST midnight, 06:30, 08:00 and 23:00. The night window ends at the next midnight. Sync imports only completed buckets, so activity within the current half hour or awaiting wearable sync can appear later. A fresh import rechecks up to 30 IST dates in an active or reconciling cycle and today's activity. A cycle's reconciliation still ends seven full IST dates after Day 120. No background schedule or webhook is required for this beta. [Steps](https://developers.google.com/health/data-types/steps) · [v4 rollUp request and response](https://developers.google.com/health/reference/rest/v4/users.dataTypes.dataPoints/rollUp).

Google Health aggregates are stored as provisional daily, morning and night totals. Rows replace earlier imports rather than accumulating. An absent value remains unknown, while a returned `countSum` of `"0"` is an explicit zero. Legacy step ledger rows take precedence on the same day. The rollup provides no per-bucket recording-method attestation, so Google Health imports never enter the verified challenge or lifetime ledger. The major cumulative milestones remain 100,000, 300,000, 600,000, 900,000 and 1,200,000. Claims are disabled by the database migration.

### Configuration

1. Provision a staging Supabase project and apply the original schema if it is a fresh project. Apply `20261221135705_personal_challenges.sql` if it is still pending, then apply [the Google Health migration](20261222080857_google_health.sql) once. Keep `dawnstride_private` outside the Data API exposed schema list.
2. In Google Cloud, use a web OAuth client, leave the consent screen in Testing, add only authorized Google test accounts and configure `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly`. Add the exact callback URI shown below as an authorized redirect URI. Google Health must be linked to the Google account before the connection can complete. [Scopes](https://developers.google.com/health/scopes) · [OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server) · [Unlinked accounts](https://developers.google.com/health/troubleshooting).
3. Add each matching DawnStride account's **Supabase Auth user UUID** to `dawnstride_private.google_beta(user_id)` as a database administrator. Google test-user authorization and this allowlist are both required. Removing a UUID prevents further imports. If retiring a user's beta access, disconnect before deleting their Auth account so DawnStride can also request revocation at Google.
4. Set the following secrets in the Supabase Edge Function environment using the dashboard or a local, untracked env file. Use independent random 32-byte base64url keys. Store key backups in the secret manager and plan server-side re-encryption or reconnection before rotating existing keys.

| Variable | Purpose |
|---|---|
| `GOOGLE_HEALTH_CLIENT_ID` | Google web OAuth client ID |
| `GOOGLE_HEALTH_CLIENT_SECRET` | Google web OAuth client secret |
| `GOOGLE_HEALTH_REDIRECT_URI` | Exact URI registered with Google, `https://<project-ref>.supabase.co/functions/v1/google-health/callback` |
| `DAWNSTRIDE_ORIGIN` | The one origin allowed to call the function, such as the HTTPS staging PWA origin |
| `GOOGLE_HEALTH_ENCRYPTION_KEY` | Base64url key for authenticated encryption of the refresh token, OAuth verifier and callback code |
| `GOOGLE_HEALTH_IDENTITY_KEY` | Independent base64url key for the opaque Google Health account identifier |
| `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` | Supabase-provided server-only settings. Keep the service key out of browser assets. |

5. After approval for the target environment, deploy only the Edge Function using `supabase functions deploy google-health --project-ref <project-ref> --no-verify-jwt`. The public GET callback consumes expiring state. All browser POSTs require an allowed origin and a current Supabase session verified against Supabase Auth. The original tab's one-time proof is required to finish linking. Keep the same tab during consent. If an installed PWA opens consent in a separate browser context, test the flow in a regular browser tab. [Supabase Edge authorization](https://supabase.com/docs/guides/functions/auth).
6. Run `bash build.sh` and stage only `public/`. For a separate staging Supabase project, set its URL and public key in the staging copy of `public/check-in.js` before staging the website. Verify the complete consent, refresh, reconnect, disconnect, rate-limit and empty-data flows with authorized test accounts. Inspect managed request logs for callback query handling and enforce access and retention controls. The app never logs OAuth requests, tokens, health records or provider response bodies. Deploy the website and apply production migrations only after approval.

### Data use and verification

The integration uses Google Health data for personal fitness monitoring. Google prohibits using this data for advertising, selling it or transferring it to ad platforms or brokers. Financial rewards are not expressly included among the approved Google Health API uses reviewed. The legacy Google Fit policy is a separate product policy and does not authorize this use. Keep monetary rewards and payments disabled, and obtain explicit written clearance from Google before considering any use tied to financial rewards. [Google Health API Developer and User Data Policy](https://developers.google.com/health/policies/health-api-developer-user-data-policy) · [Developer Terms](https://developers.google.com/health/policies/health-api-developer-terms-and-conditions) · [Google Fit verification](https://developers.google.com/fit/verification).

The scope is restricted. Before broadening access, publish a privacy policy and in-app disclosure, complete OAuth app verification and the required security assessment for server-side handling, and verify deletion and revocation behavior. The beta requires real staging verification of Google response variations, refresh-token lifetimes, wearable source coverage and standalone PWA browser handoff. If Google revocation cannot be confirmed during disconnect, members can remove the grant in Google Account settings. [Google Health app verification](https://developers.google.com/health/app-verification) · [Google OAuth token and revocation guidance](https://developers.google.com/identity/protocols/oauth2/web-server).

## Tests

The SQL tests run migrations in an in-process PostgreSQL engine with Supabase auth and Storage fixtures. The Chromium test intercepts every external network request and exercises the built website with mocked Supabase responses.

```bash
test_deps="$(mktemp -d)"
npm install --prefix "$test_deps" @electric-sql/pglite@0.6.3 playwright-core@1.66.1
bash build.sh
DAWNSTRIDE_TEST_DEPS="$test_deps" node --test *.test.cjs
deno test supabase/functions/google-health/google-health.test.ts
```

Set `DAWNSTRIDE_CHROME` to a compatible Chromium executable if Chrome is installed elsewhere. The suites cover the IST calendar, step boundaries, 5,000 + 15,000 step accumulation, duplicate suppression, reward gates and review states, cycle settlement, row ownership, preview and member screens, OTP/session, photos, profile editing, calendar, search and motion. The Google Health tests use mocked provider and database requests for OAuth, time-window attribution, empty data and error handling. Live OAuth, provider provenance, Supabase Storage and OTP and deployment need separate verification.
