# Song review setup

The review tables are already created. To enable the owner review inbox:

1. In Supabase, open **SQL Editor** and run the updated `admin-approval.sql` again. It adds the owner-only delete permission.
2. Open **Authentication → URL Configuration** and add this exact URL to **Redirect URLs**: `https://jomwanje.github.io/Jomwanjesproduction/admin-reviews.html`
3. Open `https://jomwanje.github.io/Jomwanjesproduction/admin-reviews.html`, request a sign-in link, then open the email link in the same browser.
4. Run `recent-projects.sql` in the SQL Editor to enable link-only song posting.
5. The inbox shows new and published reviews. Use **Approve and publish** to make a new review visible. **Delete review** permanently removes a review after confirmation, including its helpful reactions.
6. To feature a song, paste its public YouTube link into **Post a recent song**. The song and artist details are read from YouTube metadata, and the newest link appears first on the Studio page.

The inbox uses Supabase email-link authentication for `jomwanjegachui@gmail.com`. Its database policies permit that authenticated email to read reviews, update only the `approved` field, and delete reviews. Only that account can add recent song links. Public visitors can read the recent songs, but cannot change them or access the inbox through site navigation or search indexing.

Adding a song uses the public `noembed.com` metadata endpoint to retrieve its YouTube title and channel name. The browser uses the Supabase publishable key, which is intended for public websites. Never put a Supabase `service_role` key in this repository. The Studio page sends review-notification emails through the activated FormSubmit endpoint.

Helpful reactions are limited to one per browser storage ID and review. This discourages accidental repeat clicks but is not identity verification.

## Client account portal setup

The customer workspace lives at `/account.html`. It uses the existing Supabase project and publishable key in `client-portal-config.js`.

### Database and authentication

1. Run `client-portal.sql` in the Supabase SQL Editor. It creates client profiles (including existing Auth users), conversations, messages, payment submissions, referral points and push subscriptions. It enables participant-only row-level security and a private `client-files` Storage bucket.
2. In **Authentication → URL Configuration**, use `https://jomwanje.github.io/Jomwanjesproduction/` as the site URL and add `https://jomwanje.github.io/Jomwanjesproduction/account.html` to the redirect allowlist. Add a local development URL only if you use one.
3. Create the Google OAuth credentials in Google Cloud; they do not come from Supabase:
   - Open **Google Auth Platform → Clients** in the Google Cloud Console, choose **Create client**, and select **Web application**. If prompted, first configure the app's branding and audience.
   - Under **Authorized JavaScript origins**, add `https://jomwanje.github.io` (the origin has no repository path).
   - Under **Authorized redirect URIs**, add `https://raxiidmenlhuqajxmcrl.supabase.co/auth/v1/callback`. This callback belongs in Google Cloud, not the Supabase redirect-URL allowlist.
   - Create the client and copy its **Client ID** and **Client secret**. In Supabase, open **Authentication → Providers → Google**, enable Google sign-in, and paste both values into the fields shown there. Never put the client secret in this repository or the browser config.
4. Email/password registration, email confirmation and password recovery use Supabase Auth email links. Configure a reliable SMTP sender and review Auth email templates/rate limits before inviting customers.
5. Sign into the portal using `jomwanjegachui@gmail.com` to access the company inbox. Only this verified email can see all conversations, quote projects or verify/reject payments.

### Files and payments

- The bucket is private. Storage policies restrict uploads and downloads to the authenticated client or the company account participating in that conversation. The portal uses TUS resumable uploads and sets a 1 GiB per-file bucket limit.
- Supabase plan-level limits can prevent 1 GiB uploads even though the bucket is configured for that size. Check the project's Storage plan/maximum object size before advertising 1 GiB to customers. Storage and bandwidth may be billable.
- Customers submit payment details and a transaction reference; this is **manual verification**, not an automated M-Pesa integration. Review the receipt/reference and confirm funds have arrived before selecting **Verify payment**.
- Payment instructions displayed in the portal: M-Pesa Paybill **542542**, account **40678**; M-Pesa phone **0717 065073**; I&M Bank, Joseph Mwaura Njenga, account **059073338946150**, Mwea Branch. The SQL rules require a quote, prevent overpayment, and block the company from marking work in progress until verified payments total at least 50% of the quote. M-Pesa submissions are limited to KES quotes; USD quotes accept bank transfer only.
- The account information supplied does not include SWIFT/BIC or intermediary-bank details. Confirm whether the account accepts incoming USD transfers and provide any required routing details to international clients separately.

### Referral points and app notifications

- Each client gets a shareable referral link. One point is credited to the referrer after the referred client's first project reaches a **verified 50% deposit**. Points are currently non-cash and not redeemable; announce a redemption policy before assigning them a monetary value.
- The PWA files (`manifest.webmanifest`, `service-worker.js` and the 192/512 px app icons) support installation on compatible HTTPS browsers. On iPhone/iPad, open the page in Safari, tap **Share**, then choose **Add to Home Screen**. On Android, use Chrome's **Install app** or **Add to Home screen** menu. Chat audio recording requires microphone permission and a secure HTTPS page.
- Web Push needs VAPID credentials and a deployed Supabase Edge Function. Generate a VAPID pair in a private environment (for example, `npx web-push generate-vapid-keys`), copy only the public key to `client-portal-config.js`, and add the public key, private key and `mailto:jomwanjegachui@gmail.com` subject to the Supabase project's Edge Function secrets. Do not commit or share the private key.

  ```powershell
  supabase functions deploy send-message-notification --project-ref raxiidmenlhuqajxmcrl
  ```

  Customers must grant browser notification permission; iOS push requires the site to be installed as a web app. Without VAPID setup, conversation messages and in-page Realtime updates still work, but push notifications are unavailable.

### Smoke test

1. Register a test client, confirm the email and verify password reset.
2. Sign in as the company account in a separate browser profile; confirm that only the company account sees all client conversations.
3. Send a text message, record and preview an audio message, and send a small file in each direction; test secure playback/download links while signed in as each participant.
4. Create a quote, submit a test payment reference and verify it. Confirm that trying to start work before 50% is verified is rejected by the database; then verify enough payment and start the project.
5. Test Google sign-in, referral signup/point award, app installation and push delivery only after provider credentials and the Edge Function are configured.
