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
