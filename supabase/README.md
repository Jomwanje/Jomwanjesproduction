# Song review setup

The review tables are already created. To enable the owner review inbox:

1. In Supabase, open **SQL Editor** and run `admin-approval.sql`.
2. Open **Authentication → URL Configuration** and add this exact URL to **Redirect URLs**: `https://jomwanje.github.io/Jomwanjesproduction/admin-reviews.html`
3. Open `https://jomwanje.github.io/Jomwanjesproduction/admin-reviews.html`, request a sign-in link, then open the email link in the same browser.
4. The inbox lists new reviews. Click **Approve and publish** to make a review visible on the Studio page.

The inbox uses Supabase email-link authentication for `jomwanjegachui@gmail.com`. Its database policy permits that authenticated email to read reviews and update only the `approved` field. Public visitors cannot access the inbox through the site navigation or search indexing.

The browser uses the Supabase publishable key, which is intended for public websites. Never put a Supabase `service_role` key in this repository. The Studio page sends review-notification emails through the activated FormSubmit endpoint.

Helpful reactions are limited to one per browser storage ID and review. This discourages accidental repeat clicks but is not identity verification.
