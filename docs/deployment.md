# Deployment

The [homepage release](homepage-release.md) is a static website release through the existing Cloudflare Git integration. Use its verification and rollback steps for homepage-only changes.

## Google Health phone-step update

Publish the updated dashboard consent and privacy policy before enabling the expanded import. Ask existing beta testers to reload the dashboard and review the disclosure before selecting **Agree and refresh steps**. The update uses the existing read-only OAuth scope, allowlist, callback, secrets and database schema. From the release checkout, deploy just the Edge Function with the current Supabase CLI.

```bash
supabase functions deploy google-health --remote=yfchkemqqepiiyqjgofv --no-verify-jwt --use-api
```

Verify with an allowlisted phone-only test account that has steps within a completed 30-minute IST bucket. Enable step sharing with Google Health through Android Health Connect or Apple Health as applicable, and pull down on the Today tab of the Google Health app to sync phone records. Then refresh in DawnStride and confirm the result is `synced`, provisional records appear in `dawnstride_private.google_daily_steps`, and verified reward totals and XP are unaffected. If the result is `no_data`, check that the phone records have reached the Google Health account connected to DawnStride. If the result is `reconnect`, use the dashboard to renew Google access. For errors, look for `Google Health sync failed` in the Edge Function logs and use the reported stage, status and provider HTTP status. [Google Health local datastore sync](https://developers.google.com/health/data-management/sync/local-datastores).

## Google Health window totals and step history

1. Apply [`20261229102152_google_step_history.sql`](../supabase/migrations/20261229102152_google_step_history.sql) in staging, then in the existing production project `yfchkemqqepiiyqjgofv`. Apply only this file to an up-to-date installation. For a project managed through the SQL Editor, run the full file there as one transaction. For CLI-managed migrations, use `supabase db push --dry-run --remote=yfchkemqqepiiyqjgofv` and proceed with `supabase db push --remote=yfchkemqqepiiyqjgofv` only when the dry run lists this migration alone. [Supabase migration deployment](https://supabase.com/docs/guides/deployment/database-migrations).
2. Publish the dashboard update. The migration works with the current `google-health` Edge Function. If the previous phone-step Edge release is still pending, follow the [phone-step deployment instructions](#google-health-phone-step-update).
3. With an allowlisted account, confirm that today's total, morning and night steps, and the provisional cycle sum match the imported dates. Open **Activity** to check the latest 30 imported dates and confirm that missing window values display as a dash. Refresh the same completed interval twice and confirm that totals stay consistent when Google's data is unchanged. Check that verified qualifying steps, XP and reward status still follow the verified ledger. Disconnect the test account and confirm its imported history disappears.

## Initial setup or infrastructure changes

The steps below cover a separate, approved deployment of the Supabase schema, privacy maintenance and Google Health configuration.

## 1. Check the target and migration history

Record the currently deployed website and Edge Function version, verify your target project, and take an authorized backup. Compare the database schema and recorded migration history. If earlier SQL was applied through the SQL Editor and is already present, leave it in place. Do not run a blanket `supabase db push` or rewrite remote history to account for the move into `supabase/migrations/`.

For a disposable staging project without DawnStride schema, create the private `dawnstride-check-ins` bucket with a 3 MB JPEG limit, configure Supabase email OTP and its SMTP provider, then apply the missing migrations in this order.

1. [202612200001_check_ins.sql](../supabase/migrations/202612200001_check_ins.sql)
2. [20261221135705_personal_challenges.sql](../supabase/migrations/20261221135705_personal_challenges.sql)
3. [20261222080857_google_health.sql](../supabase/migrations/20261222080857_google_health.sql)
4. [20261222094000_privacy_controls.sql](../supabase/migrations/20261222094000_privacy_controls.sql)
5. [20261222100641_privacy_deletion_safety.sql](../supabase/migrations/20261222100641_privacy_deletion_safety.sql)
6. [20261229102152_google_step_history.sql](../supabase/migrations/20261229102152_google_step_history.sql)

The first four files preserve their original versions and contents. In an existing environment, apply only verified missing migrations with the approved workflow. Keep `dawnstride_private` out of the Data API exposed schemas. Confirm both DawnStride buckets are private and review any additional Storage buckets or object versioning before enabling self-service deletion.

## 2. Configure Google Health and maintenance credentials

Retain the existing Google web OAuth client and callback. Register the staging callback separately if the project differs. Use `https://<project-ref>.supabase.co/functions/v1/google-health/callback` exactly. Keep Google OAuth in Testing, register only authorized Google accounts, and add the corresponding DawnStride Supabase Auth user UUIDs to `dawnstride_private.google_beta(user_id)`. Request only `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly`.

Set the names from [the environment example](../.env.example) in Supabase Edge Function Secrets. Supabase injects `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Set `DAWNSTRIDE_ORIGIN` to the exact browser origin with no path. Use distinct random 32-byte base64url keys for `GOOGLE_HEALTH_ENCRYPTION_KEY` and `GOOGLE_HEALTH_IDENTITY_KEY`. Preserve existing keys on an existing installation unless performing an authorized rotation with re-encryption or reconnection.

Generate a separate 32-byte hex value with `openssl rand -hex 32`. Store it as the Edge secret `DAWNSTRIDE_PRIVACY_CRON_KEY` and the Supabase Vault secret `dawnstride_privacy_cron_key`. Store the project HTTPS base URL without a trailing slash in Vault as `dawnstride_project_url`. Keep secrets in the managed secret stores and any local copy in an ignored file.

Deploy the complete updated Edge Function after approval for that project.

```bash
supabase functions deploy google-health --project-ref <project-ref> --no-verify-jwt
```

The gateway allows Google's unauthenticated callback. The handler validates browser requests against Supabase Auth and the configured origin. Maintenance requires the independent key. An old website bundle needs updating before it can send affirmative Google Health connection consent to this function. Existing linked users keep refresh and disconnect access.

## 3. Stage and check retention before scheduling

Enable `pg_cron` and `pg_net` in the approved target. With the public pages still staged, a project administrator can dry-run the worker. Check the returned request ID in `net._http_response`. The response identifies counts and errors without returning photo paths or member identifiers. The code does not log tokens, callback URLs or photo data. Verify access controls and retention for managed request logs.

```sql
select net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name = 'dawnstride_project_url')
         || '/functions/v1/google-health/maintenance',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'x-privacy-key', (select decrypted_secret from vault.decrypted_secrets where name = 'dawnstride_privacy_cron_key')
  ),
  body := '{"mode":"dry-run"}'::jsonb,
  timeout_milliseconds := 60000
);
```

In staging, use two disposable accounts to verify actual deletion of expired objects, protection of recent photos and the latest ten approved photos for each member, and preservation of XP and check-in history. Test Google consent, rollups, reconnect, disconnect and no-data states. Test self-service deletion with a fresh OTP, a signed-out or stale session, and a simulated Storage failure, including removal of Auth and dependent rows after retry. Confirm provider log handling and revocation with an actual Google test account. A regular browser tab can complete OAuth if an installed PWA separates the initiating and callback storage contexts.

After staging passes and the operator approves enabling scheduled deletion in that target, register the job.

```sql
select cron.schedule('dawnstride-privacy-maintenance', '*/15 * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'dawnstride_project_url')
           || '/functions/v1/google-health/maintenance',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-privacy-key', (select decrypted_secret from vault.decrypted_secrets where name = 'dawnstride_privacy_cron_key')
    ),
    body := '{"mode":"run"}'::jsonb,
    timeout_milliseconds := 60000
  );
$job$);
```

Monitor `cron.job_run_details` and the resulting HTTP responses, including `retentionError`, failed requests, pending jobs and backlog. A run attempts up to 100 expired check-in files and two account jobs. Moderate photos before they age out of the review window. A queued deletion is retried after its five-minute reservation expires and the next scheduled invocation picks it up. For a staging test of retry, wait through a reservation and another scheduled run.

## 4. Publish the website after backend verification

Build with `bash build.sh` and publish only `public/` using the existing `npx wrangler deploy` command. For a separate staging Supabase project, set its URL and publishable key in the staging copy of `public/check-in.js`. Never put the service key in that file. Verify the dashboard and PWA install URL, `/privacy` and `/terms`, OTP sessions, theme, personal challenge, photo check-in, deletion and Google Health. Review the legal copy, contact address, provider terms and child-privacy procedures before making the production policy effective.

Set the verified public legal URLs in Google Auth Platform → Branding as part of the approved rollout. Keep the beta allowlist and restricted scope in place. Complete the required verification and security assessment before broader access. [Google Health app verification](https://developers.google.com/health/app-verification).

## Pause and rollback

Unschedule future retention and retry runs with `select cron.unschedule('dawnstride-privacy-maintenance');`. This does not stop a request already in progress. Remove the maintenance secret to block new deletion requests and, if necessary, roll back the website and Edge Function to the known prior versions. Keep migration history and already processed deletions intact. Reconcile pending deletion jobs before unpausing. Follow the provider and operator retention procedures for backups and logs.
