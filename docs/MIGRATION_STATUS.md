# DawnStride Supabase migration status

Read-only audit of production project `yfchkemqqepiiyqjgofv` on 29 December 2026 (UTC), against `main` at `6f9e7fe`. PostgreSQL reported version 17.12. All six original repository migrations are reflected in the live schema. The production ledger has four entries. Three record identical SQL under alternate timestamps, and one records maintenance extensions. Three live migrations have no corresponding ledger entry. The extension migration has been restored locally under its recorded version, so the reconciliation checkout has seven migration files.

## Migration inventory

| Repository migration | Production ledger at audit | Verified production state | Proposed ledger action |
| --- | --- | --- | --- |
| [202612200001_check_ins.sql](../supabase/migrations/202612200001_check_ins.sql) | No entry | Check-in table, key and status constraints, owner and timed-upload policies, authenticated column-level insert and `dawnstride_today()` match. Both private buckets are present. | Mark `202612200001` applied. Preserve the original 12-digit version. |
| [20261221135705_personal_challenges.sql](../supabase/migrations/20261221135705_personal_challenges.sql) | No entry | Private challenge tables, generated columns, validated constraints, version 1 reward seed, profiles, avatar policies, RPCs and enabled photo settlement trigger match. Later Google Health and privacy migrations supersede `dawnstride_challenge()` and `member_id()`. | Mark `20261221135705` applied. |
| [20261222080857_google_health.sql](../supabase/migrations/20261222080857_google_health.sql) | `20261222090049` | Stored SQL is byte-for-byte identical. Four Google Health tables, paused-claims constraint, private OAuth and service-only RPCs match. The later step-history migration supersedes `google_sync` and `google_status`. | Mark `20261222080857` applied, then remove the alias `20261222090049`. |
| [20261222094000_privacy_controls.sql](../supabase/migrations/20261222094000_privacy_controls.sql) | `20261222102119` | Stored SQL is byte-for-byte identical. Deletion queue, retention RPC, active-member helper and restrictive policies match, including the later Storage policy change. | Mark `20261222094000` applied, then remove the alias `20261222102119`. |
| [20261222100641_privacy_deletion_safety.sql](../supabase/migrations/20261222100641_privacy_deletion_safety.sql) | `20261222102137` | Stored SQL is byte-for-byte identical. Queue `retry_at`, fresh-session reservation RPC, and transaction-locked Storage write guard match. | Mark `20261222100641` applied, then remove the alias `20261222102137`. |
| [20261222102233_privacy_maintenance_extensions.sql](../supabase/migrations/20261222102233_privacy_maintenance_extensions.sql) | `20261222102233` | Originally remote-only. Both extensions from the stored SQL are installed. The local copy preserves the recorded SQL and version. | Keep `20261222102233`. |
| [20261229102152_google_step_history.sql](../supabase/migrations/20261229102152_google_step_history.sql) | No entry | The helper and both replacement functions match the file byte-for-byte. Their signatures, execution settings and grants match. | Mark `20261229102152` applied. |

The intact live definitions and missing rows identify `check_ins`, `personal_challenges` and `google_step_history` as applied outside the tracked ledger. The catalogs establish what was deployed. They do not establish which editor or operator ran the SQL.

## Live schema and access verification

- Compared all 12 DawnStride tables (10 private, two public). Column types, nullability, defaults, generated expressions, validated constraints, cascade rules and 16 backing indexes match the final migration definitions. Version 1 and all 11 seeded milestones match. `dawnstride_claims_paused` is validated and `claims_enabled` is false. Verified steps and Google imports use distinct tables.
- Compared all 36 final DawnStride function bodies byte-for-byte, plus signatures, return types, volatility, ownership, `SECURITY INVOKER` or `SECURITY DEFINER`, empty `search_path` and direct/effective `EXECUTE` grants. Member RPCs are authenticated and privileged OAuth, sync, step recording, claim review and privacy RPCs are service-only. No DawnStride function grants execution to `PUBLIC` or `anon`.
- RLS is enabled on every DawnStride table and on `storage.objects`. All 11 expected policies match their operation, roles, permissive or restrictive mode, and predicates. The private tables have no direct or effective table grants for `PUBLIC`, `anon`, `authenticated` or `service_role`. Only `authenticated` and `service_role` have `USAGE` on `dawnstride_private` among the API roles checked, and neither has `CREATE`. A publishable-key Data API probe returned `406 PGRST106` for `dawnstride_private`, confirming it is excluded from the exposed schemas.
- `dawnstride_settle_before_photo_change` is enabled before row-level inserts, deletes and status updates on check-ins. `storage.objects` also has the managed timestamp and direct-delete protection triggers enabled. Both DawnStride buckets are private and accept only JPEG. The check-in limit is 3 MiB and the avatar limit is 200 KiB.
- `authenticated` can read its check-ins and profile through RLS. Its check-in `INSERT` grant is limited to `user_id`, `check_in_date`, `photo_path` and `submitted_at`. Production also grants `service_role` `MAINTAIN`, `REFERENCES`, `TRIGGER` and `TRUNCATE` on `public.dawnstride_check_ins`. The original migration explicitly revokes `PUBLIC`, `anon` and `authenticated` grants on that table and leaves the platform's service-role grants outside its scope. The repair plan does not change ACLs.

### `google_step_history`

`google_window_steps(uuid,date,date)` matches the qualifying-window sum and grants execution to none of the three API roles. `google_sync(text,uuid,jsonb)` matches the lease-checked replacement and filtering of provisional daily rows and returns `cycleWindowSteps`. It is service-only. `google_status(jsonb)` matches the member-scoped snapshot with the latest 30 imported dates, today's totals and the cycle window sum. It is executable by `authenticated` within the private schema. The public challenge and sync wrappers still point at these definitions. All statements in the migration are accounted for by these three definitions and the helper's execute revocation.

### `privacy_maintenance_extensions`

The ledger holds a single SQL string with two `CREATE EXTENSION IF NOT EXISTS` statements. `pg_cron` 1.6.4 is installed in `pg_catalog` and exposes `cron.job`. `pg_net` 0.20.4 is installed in `extensions` and exposes `net.http_post`. The other installed extensions are `pg_stat_statements` 1.11, `pgcrypto` 1.3, `plpgsql` 1.0, `supabase_vault` 0.3.2 and `uuid-ossp` 1.1. [Supabase Cron](https://supabase.com/docs/guides/cron) and [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net).

The separate `dawnstride-privacy-maintenance` cron job is active at `*/15 * * * *` and targets the Google Health Edge Function's maintenance endpoint in run mode using Vault references. The ten latest cron runs succeeded. The latest completed at about 14:45 UTC at the time of the audit. Cron status confirms the scheduler ran its SQL. The asynchronous HTTP response and retention outcome were outside this check. The extension migration contains no job registration or secret values.

## History repair for owner approval

Use the original repository versions as canonical and retain the recovered extension file. This preserves the six original filenames and their SQL. Supabase CLI 3.8.0 supports the `--remote=<project-ref>` syntax below. The `applied` command inserts ledger rows without running their SQL. The `reverted` command deletes only the named ledger rows and does not undo schema changes. [Supabase CLI migration repair](https://supabase.com/docs/reference/cli/supabase-migration-repair).

1. From the reconciliation checkout, confirm the following command targets DawnStride production and shows the four observed remote versions. If the ledger has changed since the audit, compare it again before proceeding. Archive the four original `supabase_migrations.schema_migrations` rows privately before removing the aliases so their original deployment metadata remains available. Coordinate the two repairs in one maintenance window with migration deployments paused.

   ```bash
   supabase migration list --remote=yfchkemqqepiiyqjgofv
   ```

2. **After approval**, record all six verified repository versions before removing the three aliases. Verify the insert succeeded before running the second command. The hosted CLI confirmation is left enabled.

   ```bash
   supabase migration repair --remote=yfchkemqqepiiyqjgofv --status applied \
     202612200001 20261221135705 20261222080857 \
     20261222094000 20261222100641 20261229102152

   supabase migration repair --remote=yfchkemqqepiiyqjgofv --status reverted \
     20261222090049 20261222102119 20261222102137
   ```

3. Compare the local and remote lists again and preview pending migrations. The expected result is seven matching versions, including `20261222102233`, and no pending SQL. If either repair command is interrupted or fails, list the remote ledger and review the remaining delta before retrying.

   ```bash
   supabase migration list --remote=yfchkemqqepiiyqjgofv
   supabase db push --dry-run --remote=yfchkemqqepiiyqjgofv
   ```

The audit used read-only catalog, migration-ledger and scheduler queries, a schema-exposure probe, and static SQL comparisons. It did not exercise a signed-in Google Health sync, check-in upload, or maintenance/deletion request. No migrations, repair commands, resets, data changes or production configuration changes were made. The ledger still awaits approval.
