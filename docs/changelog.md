# Changelog

## Journey preview

- Play Journey now animates 50 preview XP per simulated day and shows a simulated streak and milestone count. Stopping or completing the replay restores member progress or the guest sample.

## Privacy controls and repository layout

- Added the Privacy & account dialog, permanent account deletion, Google Health consent, and public privacy and terms pages.
- Added photo retention with a 72-hour threshold, the latest ten available approved photos per member, and a scheduled worker that preserves photo history.
- Added a separate database migration for active Auth session validation, upload serialization and safe job retries.
- Organized the browser source under `src/`, migrations and backend under `supabase/`, tests under `tests/` and documentation under `docs/`. The allowlisted Cloudflare build still publishes flat asset paths.
- Preserved approved UI, PWA install scope, OAuth callbacks, Supabase data and Storage conventions, and Google Health reward restrictions.
