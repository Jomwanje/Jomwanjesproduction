# Jomwanjesproduction
Jomwanje's Productions is a web design and development service based in Eldoret, Kenya. It builds business websites, e-commerce websites and custom web applications and works remotely with clients in Kenya, the United States, the United Kingdom, Canada, Australia, the United Arab Emirates, Saudi Arabia, Qatar, Ireland, Netherlands, Germany, South Africa, Nigeria and Ghana. Music production services are also available online. Contact the business through WhatsApp or email for a project quote.

## Client account portal

The site includes a private customer workspace at `account.html` for Google or email/password sign-in, email password recovery, real-time project chats with audio/video/file attachments, in-chat voice/music recording, quote payments with private receipt uploads, and KSh 500 referral rewards. The company signs into the same page using `info@jomwanjes.com` to reply, send files, create quotes, verify payment evidence and process reward requests. The workspace separates the dashboard, inbox and rewards into app-style views. The account page remains a PWA without an in-page install button: on Android, open the secure site directly in Chrome and choose **Install app** or **Add to Home screen** from Chrome's menu; on iPhone/iPad, use Safari's **Share → Add to Home Screen**. The separately signed Flutter Android app is distributed from a GitHub Release after signing setup; do not install debug builds as the public app.

Before using the portal:

1. Run [`supabase/client-portal.sql`](./supabase/client-portal.sql), then [`supabase/referral-rewards.sql`](./supabase/referral-rewards.sql), then [`supabase/client-portal-upgrades.sql`](./supabase/client-portal-upgrades.sql), in the existing Supabase project's SQL Editor. The scripts add transparent referral activity, KSh 500 wallet earnings, M-Pesa payout requests, receipt-backed payments and idempotent push-subscription registration. A referred client becomes active only after a full order payment is verified.
2. In Supabase **Authentication → URL Configuration**, set the site URL to `https://jomwanjes.com/` and add `https://jomwanjes.com/account.html` as an allowed redirect URL. The owner sign-in button uses a secure email link, so the `info@jomwanjes.com` account must exist or email sign-ups must be enabled.
3. Enable Google under **Authentication → Providers → Google**. Store the Google OAuth client ID and secret in the Supabase dashboard; the Google OAuth callback URI is `https://raxiidmenlhuqajxmcrl.supabase.co/auth/v1/callback`.
4. Use a Supabase plan and Storage settings that allow files up to 1 GiB per object. The site uses resumable TUS uploads in 6 MiB chunks, but the project's plan may impose a lower maximum. Large storage usage may incur provider charges.
5. See [`supabase/README.md`](./supabase/README.md) for email, payment, referral and push-notification setup. M-Pesa and bank transfers are submitted for manual verification; the site does not claim that a payment succeeded just because a client enters a reference or uploads a receipt.

Only the existing Supabase publishable key is used in browser code. Never add the service-role key, Google client secret or VAPID private key to this repository.

## Android client app

The Flutter client source, GitHub Actions build and signed-release setup are documented in [`client-app/README.md`](./client-app/README.md). The action builds a debug APK for testing and can attach a signed `jomwanje-client.apk` to a GitHub Release after signing secrets are configured and a `v*` tag is pushed. There is no website APK download link until the first signed release exists.

## Custom domain setup

The repository includes a `CNAME` file for `jomwanjes.com`. At the domain registrar, configure:

- Apex `@` records: four GitHub Pages A records (`185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`)
- `www` record: CNAME to `jomwanje.github.io`

After DNS propagates, enable the custom domain in GitHub **Settings → Pages** and enforce HTTPS. GitHub Pages will redirect the old `github.io` URL and `www` hostname to the primary domain.

The public [`domains.html`](./domains.html) page is a long-form domain registrar guide with a Dynadot referral link and code. It is intentionally not displayed in the primary navigation.

## Service pages and editorial blog

The site now has focused pages for [small-business website design](./small-business-website-design.html) and [workflow automation](./workflow-automation-services.html). E-commerce, custom web applications and online music production already have their own pages, so the new pages link to those instead of duplicating them.

The public [blog](./blog.html) is managed from `admin-reviews.html` using the existing owner email-link sign-in. Before publishing, run [`supabase/blog-posts.sql`](./supabase/blog-posts.sql) in the existing Supabase project's SQL Editor. The script creates the blog table, owner-only write policies, public access only to published posts, and the public blog-photo bucket. No new Supabase Auth redirect URL is needed because the editor uses the existing `admin-reviews.html` sign-in.

In the admin page, expand **Blog articles**, then use **Write a blog article** to save drafts or publish, edit or unpublish articles, add up to eight JPG/PNG/WebP/AVIF/GIF photos (10 MB each), and optionally cite an HTTPS source URL. Article body text is plain text; separate paragraphs with a blank line. The post page provides a photo slideshow and the blog index provides **Read more** links.

Visitors can choose **Subscribe for Blogs (Free)** on the blog page. A confirmation email is required before the address receives future post summaries; every email includes the article's **Read more →** link and an unsubscribe link. To enable it, run [`supabase/blog-subscriptions.sql`](./supabase/blog-subscriptions.sql), verify a sender domain with Resend, save `RESEND_API_KEY` and `BLOG_FROM_EMAIL` as Supabase Edge Function secrets, then deploy `supabase/functions/blog-subscription` with the repository's Supabase CLI configuration. Its public opt-in and confirmation endpoints require JWT verification to be disabled; its publishing action separately checks the signed-in owner email before sending. On a first publish, the admin automatically emails the short excerpt to confirmed subscribers and records each delivery's status in `blog_email_deliveries`. Full provider setup and testing steps are in [`supabase/README.md`](./supabase/README.md).

To edit existing YouTube song posts from the admin, rerun [`supabase/recent-projects.sql`](./supabase/recent-projects.sql) to grant the owner account update permission. Posted product, article, song and review lists are collapsed in the admin until opened.

Write original, helpful pieces connected to the business's knowledge. For timely topics, verify dates and details and cite reliable sources; do not copy articles, publish unverified claims, or create pages solely to capture unrelated trends. The blog listing is in the sitemap. Individual articles are loaded from Supabase into a static GitHub Pages template; search engines may need to render the page's JavaScript, and indexing is not guaranteed. Server-rendered article pages would require a different publishing/hosting setup.

## Jumia Kenya affiliate product page

The public `shop.html` page lists product links posted by the site owner. Product pages, checkout, delivery and customer support remain on Jumia Kenya. Some links may earn an affiliate commission; pay-on-delivery availability depends on the item and delivery location.

Before posting products, run [`supabase/affiliate-products.sql`](./supabase/affiliate-products.sql) in the existing Supabase project's SQL Editor. This creates the public product catalogue, the public product-photo bucket, and policies that let only the owner account upload or delete products and photos. Rerun this script after its product-link constraint is updated. Then open `admin-reviews.html`, sign in as `info@jomwanjes.com`, and use the **Post a Jumia product** section. Each product accepts up to eight photos (10 MB each) and a secure Jumia Kenya product link or `jmia.io` JForce short link.
