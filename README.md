# DawnStride

DawnStride is a web app for iPhone and Android. The public-facing design and private beta are served from `dist/`. The current preview is at https://dawnstride.sandy-bow-0910.chatgpt.site.

## Enable the photo beta in your Supabase project

1. Under **Storage**, create a bucket named `dawnstride-check-ins`. Keep it **private**. Set its maximum file size to **3 MB** and allow **image/jpeg**.
2. Open **SQL Editor** and run `supabase/migrations/202612200001_check_ins.sql`. It creates private per-user check-in records, an upload policy and a signed-in check-in endpoint.
3. Under **Authentication → Email Templates**, set **Magic Link** and **Confirm Signup** to include `{{ .Token }}`. The app uses six-digit email codes. Configure custom SMTP before sending codes to testers outside the project team. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates) · [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp).
4. Sign in on a phone and submit a photo between **6:30 a.m. inclusive and 6:35 a.m. exclusive IST**. Verify it appears in the private bucket and in `dawnstride_check_ins` with status `pending`. Refresh the check-in to verify it remains a single row.
5. Review the photo from **Storage** as the project operator. Set the matching row in **Table Editor → dawnstride_check_ins** to `accepted` or `rejected`. Confirm the updated status appears in the member's app after refresh.

The browser uses the Supabase project URL and publishable key in `dist/check-in.js`. Keep owner credentials and server secret keys in the Supabase dashboard or hosting secret settings.

The beta currently records actual photo submissions and review status. The streak and XP ledger, automated photo review, gift cards and payments are planned separately.
