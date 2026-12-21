# DawnStride project context

Last updated 21 December 2026. The guest dashboard update is packaged for manual upload. Its production deployment is unconfirmed.

## Approved design

The reference is [DawnStride dashboard prototype v2](https://dawnstride-track.sandy-bow-0910.chatgpt.site). If that private preview is unavailable, use the checked-in dashboard renderer and landscape as the design reference. The signed-out homepage and signed-in dashboard share the same visual style. The earlier full-page running-shoe promotion is retired.

- The visitor sees a labeled Day 24 example with 1,200 XP and one of four gift milestones. The preview is illustrative and does not create a user or a check-in.
- The member sees only their own progress. With no accepted check-ins, they start at Day 0 and 0 XP.
- The animated track shows a two-legged runner, dots, four gift markers and a final medal milestone. Keep the light and night scenes, circular theme wipe, animated toggle, moving navigation pill, loading skeleton, swipe actions, stacked notifications, expanding reward search, progress fill, menu animation, magnetic buttons and hold-to-submit interaction.
- The landing page keeps the install guide, photo example and email sign-in available. The top button opens sign-in. Activity and Rewards are usable in preview. Play journey is a simulation. It never records progress.

## Rules currently implemented

- The daily window opens at 6:30 AM IST and closes at 6:35 AM IST, with the closing instant excluded. A photo should show running shoes and part of a tree or garden grass.
- A manual reviewer accepts or rejects submitted photos. Each distinct approved date earns 50 XP. Pending and declined submissions award zero. A gap or rejection breaks the streak. Previously earned XP stays. A later review correction recalculates the results.
- The longest approved streak determines gift card milestones at 10, 30, 60 and 90 consecutive mornings. The track ends at 120 days with a planned medal and a year of membership. There is no day 15 milestone. The current calculation retains milestones after a streak resets.
- The beta displays eligibility only. Payments, automatic photo verification, email gift delivery and subscription fulfillment are not enabled. The proposed monthly fee is ₹99. Real rewards need server-side verification and issuance records.

## Code and hosting

- Private repository [LizanshMathur/dawnstride](https://github.com/LizanshMathur/dawnstride), branch main. The integrated file upload was previously observed at commit b6ae1d4. Check the actual head before future changes.
- [Production address](https://dawnstride.lizanshmathur611.workers.dev/) on Cloudflare Workers, with GitHub connected. GitHub Pages is unused. The web files live at the repository root.
- index.html, site.js and styles.css implement the public preview and sign-in presentation. The fragment #daily opens sign-in. The fragment #download opens installation help. The menu includes the photo guide.
- dashboard.html and member.js handle signed-in sessions, private data and uploads. check-in.js hosts the shared Supabase client, OTP flow and photo preparation. app.js draws the scene. motion.js handles interactions. state.js derives the stats and renders the calendar, tabs, milestones and replay. dashboard.css contains the shared theme. valley.png contains both panoramas.
- The deployment copies only selected web files to public and generates wrangler.jsonc in the build environment. Keep the existing Cloudflare commands for this patch. The old hero.webp is still in the build list. Leave it in the repo until that command changes. The new page never references it.
- Supabase uses dawnstride_today(), dawnstride_check_ins and the private dawnstride-check-ins bucket. The browser uses the existing publishable key. The initial database setup is complete. No schema change accompanies this patch.

## Handoff

The five-file patch updates index.html, styles.css and site.js and introduces AGENTS.md and CONTEXT.md. These notes are repository files, excluded from the website build. Keep any newer project-specific instructions if merging into a repository that already has these files.

Development verification used Chromium with simulated Supabase responses. The tests cover the guest preview, activity, rewards, responsive layouts, login, session restoration, photo flow, XP, milestones and logout. A real email code and an in-window phone upload still need a live test after deployment. Check the root in a private window to see the guest screen. A browser with an active account should land on the actual dashboard.

When starting a new session, give the assistant access to the current repository or attach the latest project ZIP. Ask it to read AGENTS.md and CONTEXT.md first. Update the deployment status here once the owner verifies the new version.
