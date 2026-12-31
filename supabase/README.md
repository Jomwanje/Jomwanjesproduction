# Song review setup

The review tables are already created. To enable the owner review inbox:

1. In Supabase, open **SQL Editor** and run the updated `admin-approval.sql` again. It adds the owner-only delete permission.
2. Open **Authentication → URL Configuration** and add this exact URL to **Redirect URLs**: `https://jomwanjes.com/admin-reviews.html`
3. Open `https://jomwanjes.com/admin-reviews.html`, request a sign-in link, then open the email link in the same browser.
4. Run `recent-projects.sql` in the SQL Editor to enable link-only song posting and owner-only edits of posted song details and YouTube links.
5. The inbox shows new and published reviews. Use **Approve and publish** to make a new review visible. **Delete review** permanently removes a review after confirmation, including its helpful reactions.
6. To feature a song, paste its public YouTube link into **Post a recent song**. The song and artist details are read from YouTube metadata, and the newest link appears first on the Studio page.

The inbox uses Supabase email-link authentication for `info@jomwanjes.com`. Its database policies permit that authenticated email to read reviews, update only the `approved` field, and delete reviews. Only that account can add recent song links. Public visitors can read the recent songs, but cannot change them or access the inbox through site navigation or search indexing.

Adding a song uses the public `noembed.com` metadata endpoint to retrieve its YouTube title and channel name. The browser uses the Supabase publishable key, which is intended for public websites. Never put a Supabase `service_role` key in this repository. The Studio page sends review-notification emails through the activated FormSubmit endpoint.

Helpful reactions are limited to one per browser storage ID and review. This discourages accidental repeat clicks but is not identity verification.

## Editorial blog setup

1. Run `blog-posts.sql` in the existing Supabase project's SQL Editor. It creates the blog table, row-level policies, and a public `blog-post-images` bucket. The owner email is `info@jomwanjes.com`; only that authenticated account can create, edit, publish, unpublish or delete articles and upload/delete their photos. Public visitors can read published posts only.
2. No additional Auth redirect URL is needed: the blog editor is part of `admin-reviews.html`, which already uses the owner email-link sign-in.
3. Open `https://jomwanjes.com/admin-reviews.html`, sign in as the owner, and use **Write a blog article**. Save a draft until it is ready, then select **Publish this article**. Add up to eight JPG, PNG, WebP, AVIF or GIF photos (10 MB each); multiple images form a slideshow on the article page. A source URL is optional and must use HTTPS.
4. Write original, useful articles. For current news or trends, verify dates and facts, cite a reliable source and add your own context. Do not copy articles or imply that an unrelated trend is connected to the company's services.

The public blog index is `https://jomwanjes.com/blog.html`. Article bodies and metadata are loaded from Supabase by browser JavaScript because the public site uses GitHub Pages. Google can render JavaScript, but discovery and indexing of dynamically loaded articles can be less predictable than server-rendered pages; indexing or rankings are never guaranteed.

### Free blog email subscriptions

1. Run `blog-subscriptions.sql` after `blog-posts.sql`. It creates private subscriber and delivery tables; browser/anonymous roles cannot read subscriber email addresses or change subscription state.
2. Create a Sender account, add `jomwanjes.com` under **Account settings → Domains**, and configure the SPF, DKIM and DMARC records Sender provides. Follow Sender's [transactional email setup](https://www.sender.net/help/transactional-emails/setting-up-transactional-emails/) and [domain authentication guide](https://www.sender.net/help/deliverability-compliance/spf-dkim-dmarc-setup/). You can use the existing Dynadot mailbox `info@jomwanjes.com` as the From address; you do not need to create a second mailbox. Keep the existing Dynadot MX records so that mailbox continues receiving replies. If Sender requires an SPF update, merge its include with the existing SPF record rather than adding a second SPF record. Sender's transactional email feature is available on its Free plan, subject to that plan's sending and API rate limits.
3. In Sender **Account settings → API access tokens**, create a long-lived API token and store it securely. In Supabase **Edge Function Secrets**, add `SENDER_API_KEY` with that token and set `BLOG_FROM_EMAIL` to `info@jomwanjes.com`. The function receives `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` from its Supabase runtime. Never put the Sender token or service-role key in website JavaScript or this repository.
4. From the repository root, deploy the endpoint. The checked-in `supabase/config.toml` disables the gateway JWT check for this public opt-in/confirmation endpoint; the function itself still validates the signed-in `info@jomwanjes.com` owner before any publish action.

   ```powershell
   supabase functions deploy blog-subscription --project-ref raxiidmenlhuqajxmcrl
   ```

   Run those commands separately in **PowerShell or Command Prompt**, not in SQL Editor or inside the Edge Function source. If `supabase login` creates a browser sign-in flow, finish it before running the deploy command. The function uses the service key only inside the Edge Function. Each first-time publish sends a short summary to confirmed subscribers using Sender's transactional REST API and records each provider submission as sent or failed in `blog_email_deliveries`; the admin displays the counts. Sender's own **Transactional emails → Logs** shows delivery events; on the Free plan, Sender documents one-day log retention, while the site's delivery table keeps its per-article records.
5. Test using an address you control: choose **Subscribe** in the blog footer, confirm the message from your inbox, publish a new article from the admin, and check its short excerpt, **Read more →** URL and unsubscribe link. Test the unsubscribe link too. Confirmation links expire after 24 hours; repeat requests are throttled for ten minutes per address.

Only confirmed addresses receive newly published articles. Editing an already-published article does not send another email; unpublishing and publishing it again will retry delivery to subscribers who did not already receive it. Delivery results appear in the admin blog status. Sender's sending quotas, API rate limits and any charges are governed by the Sender account.

## Client account portal setup

The customer workspace lives at `/account.html`. It uses the existing Supabase project and publishable key in `client-portal-config.js`.

### Database and authentication

1. Run `client-portal.sql` in the Supabase SQL Editor. It creates client profiles (including existing Auth users), conversations, messages, payment submissions, referral points and push subscriptions. It enables participant-only row-level security and a private `client-files` Storage bucket.
2. Run `referral-rewards.sql` in the SQL Editor after the portal schema. It upgrades referral awards to KSh 500 per referred client after the client's full order payment is verified, and adds invite activity, wallet balances, M-Pesa payout requests and reviewed service-credit requests. Existing referred clients with a fully verified order are credited once by this upgrade.
3. Run `client-portal-upgrades.sql` after both scripts. It adds private receipt metadata to payment submissions, accepts full transaction messages, and installs the secure `register_client_push_subscription` RPC so repeat notification setup updates an existing browser endpoint instead of failing on its unique constraint.
4. In **Authentication → URL Configuration**, use `https://jomwanjes.com/` as the site URL and add `https://jomwanjes.com/account.html` to the redirect allowlist. Add a local development URL only if you use one.
5. Create the Google OAuth credentials in Google Cloud; they do not come from Supabase:
   - Open **Google Auth Platform → Clients** in the Google Cloud Console, choose **Create client**, and select **Web application**. If prompted, first configure the app's branding and audience.
   - Under **Authorized JavaScript origins**, add `https://jomwanje.github.io` (the origin has no repository path).
   - Under **Authorized redirect URIs**, add `https://raxiidmenlhuqajxmcrl.supabase.co/auth/v1/callback`. This callback belongs in Google Cloud, not the Supabase redirect-URL allowlist.
   - Create the client and copy its **Client ID** and **Client secret**. In Supabase, open **Authentication → Providers → Google**, enable Google sign-in, and paste both values into the fields shown there. Never put the client secret in this repository or the browser config.
6. Email/password registration, email confirmation and password recovery use Supabase Auth email links. Configure a reliable SMTP sender and review Auth email templates/rate limits before inviting customers.
7. Sign into the portal using `info@jomwanjes.com` to access the company inbox. Only this verified email can see all conversations, quote projects, verify/reject payments or process referral rewards.

### Files and payments

- The bucket is private. Storage policies restrict uploads and downloads to the authenticated client or the company account participating in that conversation. The portal uses TUS resumable uploads and sets a 1 GiB per-file bucket limit.
- Supabase plan-level limits can prevent 1 GiB uploads even though the bucket is configured for that size. Check the project's Storage plan/maximum object size before advertising 1 GiB to customers. Storage and bandwidth may be billable.
- A client opens **Pay this quote** to see the M-Pesa or bank details, enters the amount and full transaction confirmation, and can attach an image/PDF receipt. This is **manual verification**, not an automated M-Pesa integration. The company opens **Review payment details**, checks the transaction and receipt, and confirms the funds have arrived before selecting **Verify payment**.
- Payment instructions displayed in the portal: M-Pesa Paybill **542542**, account **40678**; M-Pesa phone **0717 065073**; I&M Bank, Joseph Mwaura Njenga, account **059073338946150**, Mwea Branch. The SQL rules require a quote, prevent overpayment, and block the company from marking work in progress until verified payments total at least 50% of the quote. M-Pesa submissions are limited to KES quotes; USD quotes accept bank transfer only.
- The account information supplied does not include SWIFT/BIC or intermediary-bank details. Confirm whether the account accepts incoming USD transfers and provide any required routing details to international clients separately.

### Referral rewards and app installation

- Each client gets a shareable referral link. A referred client appears as pending until **one of their orders is fully paid and all payments are verified**. Music and web-design orders both qualify. The referrer then earns KSh 500 once for that client, regardless of how many orders they place; six active referrals earn KSh 3,000. The account shows each invite's active/pending status and the available balance.
- Clients can request an M-Pesa payout to a phone number or keep the balance for service credit on an open KSh-quoted order. Payouts are manual: the company sends the money and records the M-Pesa transaction reference when marking a request paid. Service credit is applied as a verified payment only after the company approves the request. Rejected requests return to the available balance. The wallet and approval checks run in the database so balances cannot be spent twice.
- The website PWA uses `manifest.webmanifest`, a site-wide service worker and valid 192/512 px app icons; the account page intentionally has no install button. On Android, open the live HTTPS site directly in Chrome (not Incognito or an in-app browser), then choose **Install app** or **Add to Home screen** from Chrome's menu. On iPhone/iPad, open the page in Safari and use **Share → Add to Home Screen**. Install availability depends on the device and browser. The native Flutter client is separate; its signed APK is published through GitHub Releases after signing is configured. Do not use CI debug APKs as the public app. Chat audio recording in the website requires microphone permission and a secure HTTPS page.

### Set up reply push notifications (VAPID)

Push notifications stay unavailable until you generate a VAPID key pair, save the keys in the right places, and deploy the notification function. Do these steps as the site owner. You need **Node.js/npm** and a Supabase account with permission to change Edge Function secrets. Run `client-portal-upgrades.sql` first so repeated notification setup safely upserts the endpoint.

1. **Generate a key pair on your own computer.** Open PowerShell and run:

   ```powershell
   npx --yes web-push generate-vapid-keys --json
   ```

   The output contains `publicKey` and `privateKey`. Keep the PowerShell window private. Do not paste the private key into chat, a website, GitHub, or this repository. Generate the pair once and keep using the same pair.

2. **Publish only the public key.** Open `client-portal-config.js` in the repository and replace the empty `vapidPublicKey` value with the generated `publicKey`, keeping the quotes. Save and push that change to GitHub. The public key is meant to be used by the website; never put the private key in this file.

3. **Save all three values as Supabase Edge Function secrets.** Open [Edge Function Secrets for this Supabase project](https://supabase.com/dashboard/project/raxiidmenlhuqajxmcrl/functions/secrets). Choose **Add new secret**, then create these exact name/value pairs:

   | Name | Value |
   | --- | --- |
   | `VAPID_PUBLIC_KEY` | The same generated `publicKey` used in `client-portal-config.js` |
   | `VAPID_PRIVATE_KEY` | The generated `privateKey` (keep this only in Supabase secrets) |
   | `VAPID_SUBJECT` | `mailto:info@jomwanjes.com` |

   Click **Save**. The private key must never be committed to GitHub or placed in browser code.

4. **Deploy the notification function.** Install the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) if it is not already installed. On Windows, the CLI documentation lists Scoop as an installation option. Open a VS Code terminal in the repository folder (the folder containing `supabase`), then run:

   ```powershell
   supabase login
   supabase functions deploy send-message-notification --project-ref raxiidmenlhuqajxmcrl
   ```

   `supabase login` prompts for a Supabase Personal Access Token; dashboard sign-in alone does not authenticate the CLI. Create a token from [Supabase Account → Access Tokens](https://supabase.com/dashboard/account/tokens), then paste it only into the local terminal prompt. Never send it in chat or commit it. The deploy command publishes `supabase/functions/send-message-notification` to this project.

5. **Turn notifications on for each device.** After the website's public-key update is live and the function is deployed, sign into the client account on the device and choose **Enable reply notifications**. Allow the browser's notification prompt. On iPhone/iPad, first install the site from Safari using **Share → Add to Home Screen**, then open the installed app and enable notifications. Send a test reply from the company account.

If you do not see the notification option become available after these steps, confirm that the public key in the website matches `VAPID_PUBLIC_KEY`, all three secrets were saved, and the function deploy completed successfully. Without this setup, conversation messages and in-page Realtime updates still work, but push notifications do not.

### Smoke test

1. Register a test client, confirm the email and verify password reset.
2. Sign in as the company account in a separate browser profile; confirm that only the company account sees all client conversations.
3. Send a text message, attach audio/photo/video/files, record and preview a voice/music message, and test secure media playback/download links while signed in as each participant.
4. Create a quote, open **Pay this quote**, submit a test transaction confirmation with a receipt, and verify it as the company. Confirm that trying to start work before 50% is verified is rejected by the database; then verify enough payment and start the project.
5. Test Google sign-in and referral tracking: a linked client stays pending through partial payments, becomes active after a fully verified music or web-design order, and credits the referrer KSh 500 only once. Test an M-Pesa payout request and reference recording, then test a service-credit request on a quoted KSh order.
6. Test app installation and push delivery only after provider credentials and the Edge Function are configured.
