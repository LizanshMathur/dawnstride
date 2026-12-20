# DawnStride dashboard beta

## Install the update

1. Keep a copy of the current deployment or record its Git commit.
2. Extract the ZIP. Put all website files together in the same directory as the existing index.html. Use the repository root if the old page lives there, or dist if that is your web root. The dashboard uses relative links and requires no build step. This guide is optional.
3. Review the change list and commit the update. Keep the existing database migrations, hosting settings and any custom domain files. This is an update for the existing Supabase project. No database script is needed.
4. After deployment, open the existing HTTPS site and refresh once. A session on the same origin should open the dashboard. A different origin or a new browser will require sign-in. Use the avatar to change appearance, access the install guide or sign out.

## Verify with a beta account

- A new member starts at Day 0 with 0 XP. An existing member sees their own reviewed history. Play journey previews 120 days and returns to actual progress.
- From 6:30 AM until just before 6:35 AM IST, open Daily check-in. Take a photo showing shoes and a tree or grass. Preview it and hold to submit. The server decides whether a submission is in the window. A pending photo should show no XP and prevent a second upload.
- Review the photo privately as the project operator. In the existing dawnstride_check_ins table, update only the matching pending row to accepted or rejected once reviewed. Do not use a privileged key in the browser.
- Select Refresh in the dashboard footer. An accepted day adds 50 XP once. Confirm the calendar entry, then reload to confirm the total stays unchanged. A rejection earns zero.
- Check that signing out returns to the sign-in page and that a second account sees only its own history.

## Scoring

The dashboard calculates XP from all distinct accepted dates. Missed or rejected days end a streak without removing previously awarded XP. Consecutive pending days at the end of a run preserve the prior confirmed streak until review. The current streak can exceed 120, while the track stops at 120. The longest accepted streak determines the milestones at 10, 30, 60, 90 and 120. Changing a reviewed row later recalculates progress.

The beta tracks eligibility only. It does not deliver gift cards, grant subscriptions or process payments. Real reward fulfillment should independently verify eligibility on the server and record issuance before sending any reward.

## Rollback

Restore the previous website files from the deployment backup or revert the upload commit. The integration adds no database objects and requires no database rollback.
