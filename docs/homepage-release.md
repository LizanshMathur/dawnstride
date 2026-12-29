# Premium homepage release

DawnStride’s public root uses the supplied sunrise and night design, typography, illustrations, splash and optional ambient sound. The page includes a 120-day journey simulation, gift-card milestone explorer, illustrated photo guide, founder section, FAQ, legal links and installation instructions. The founder section uses third-person copy and the supplied illustrated doorway. Subscription pricing, payments and gift-card claims stay disabled.

## Entry points

| URL | Behavior |
| --- | --- |
| `/` | Public homepage. Sign In and the replay’s Start challenge button lead to `/app#daily`. |
| `/#gift-cards` | Public version 1 reward preview. |
| `/app` | Original guest landscape and preview. Email OTP and an existing session lead to the member dashboard. |
| `/dashboard` and `/dashboard.html` | Member dashboard and the installed PWA’s start page. A signed-out launch opens OTP on `/app#daily`. |
| `/#daily`, `/#download`, `/#check-in`, `/#dashboard`, `/#activity`, `/#rewards` | Forward to the corresponding app fragment, including incoming query parameters. Old standalone root launches go to the dashboard. |
| `/privacy`, `/terms` | Existing public legal pages. |

The manifest retains the root app identity and scope. The Android prompt is offered inside the install guide when the browser supplies the install event. The guide includes manual Android and iPhone instructions. The supplied QR still resolves through the legacy install bookmark. The Google Health OAuth callback and its dashboard return work at the same URLs.

The homepage replay operates without a Supabase client, adds 50 preview XP per simulated day and resets on reopening. The version 1 examples match the milestone days, approved photo targets and verified step thresholds in the original challenge migration. The member dashboard continues to use the member’s server-side definitions. Verified steps and Google Health provisional steps remain separate.

## Files

| Change | Files |
| --- | --- |
| Added | `src/pages/app.html` for the former guest homepage, `src/css/morning.css`, `src/js/ui/morning.js`, `src/js/ui/install.js`, and this release guide. |
| Added supplied artwork | `src/assets/homepage/app.png`, `day.webp`, `door.webp`, `dusk.webp`, `mobile-night.webp`, `mobile.webp`, `morning.webp`, `night.webp`, `shoe.webp`, `spot-0.webp`, `spot-1.webp`, `spot-2.webp` and `phone.svg`. |
| Added supplied fonts and animation assets | `src/assets/homepage/manrope.woff2`, `newsreader.woff2`, `manrope-LICENSE.txt`, `newsreader-LICENSE.txt`, `lucide-LICENSE.txt` and `gsap.min.js`. |
| Updated | `src/pages/index.html`, `dashboard.html`, `privacy.html`, `terms.html`, `src/js/core/state.js`, `src/js/features/check-in.js`, `src/js/features/member.js`, `src/js/ui/site.js`, `src/manifest.webmanifest` and `build.sh`. |
| Updated verification and documentation | `tests/browser/build.test.cjs`, `tests/browser/dashboard.test.cjs`, `AGENTS.md`, `CONTEXT.md`, `README.md`, `docs/architecture.md`, `docs/deployment.md` and `docs/changelog.md`. |
| Removed | None. The former root page content moved to `/app`. |

The build publishes 44 allowlisted files. The source archive, setup scripts, editable project files, local graph and generated output stay outside Git and the production assets. Newsreader and Manrope use their bundled OFL notices. The icon license is bundled and the animation vendor file includes its [GSAP license reference](https://gsap.com/standard-license).

## Verification

- `bash build.sh` passed. Local Wrangler served all 44 assets, the homepage, legal routes and legacy application URLs. The dashboard redirect preserved Google Health and other query values. Source paths, Supabase configuration and environment files returned 404. Generated HTML and JavaScript contained no privileged key or test fixture patterns.
- The Node suite passed nine checks, including the isolated PostgreSQL challenge and privacy suites. Chromium covered desktop and narrow mobile layouts, both themes, reduced motion, replay and XP restoration, all 11 milestone targets, the iPhone and Android guide, a mocked native install event, legacy anchors, installed launch, mocked OTP, persistent session, sign-out and zero XP for a new member. Chromium reported no manifest installability errors in a normal local browser profile.
- The member browser suite also exercised check-in and upload states, profile and avatar, Google Health callback and provisional sync, disconnect and account deletion. The Edge Function type-check passed and all eight Deno backend tests passed.
- Physical Android and iPhone installs, real OTP delivery and live private account actions were outside local verification. Web App shortcuts created outside standalone mode follow the browser’s own launch behavior. An iPhone user should enable Open as Web App when Safari offers it. After a release, check a fresh Home Screen install and an existing installed session on each platform using a disposable account.

## Infrastructure

| Component | Manual changes |
| --- | --- |
| Supabase | No changes required. |
| Cloudflare | No changes required. The existing Git integration builds and deploys when main is updated. |
| Google Cloud | No changes required. |

## Rollback

The release is a single website commit. Revert it on current main and push the revert so the existing Cloudflare Git deployment publishes the previous homepage and manifest. Run the build from a clean checkout, since its allowlist rejects leftover files from newer releases.

```bash
git switch main
git pull --ff-only origin main
homepage_commit=$(git log -1 --diff-filter=A --format=%H -- src/js/ui/morning.js)
git revert "$homepage_commit"
git push origin main
```

After deployment, check the root, the installed start URL and the dashboard callback route. A rollback to the old homepage removes `/app`, so newly saved `/app` bookmarks require the restored root. The dashboard remains reachable at the existing `/dashboard` URL. The rollback affects only website files.
