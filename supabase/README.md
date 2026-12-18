# Song review setup

1. Open the Supabase project `raxiidmenlhuqajxmcrl`, then go to **SQL Editor**.
2. Run the contents of `reviews.sql` once. The site can then save ratings and comments. Public visitors can read only reviews you approve; new reviews are pending by default.
3. To review submissions, open **Table Editor → song_reviews**. Set `approved` to `true` to publish a review, or delete a submission you do not want to keep. Never approve a review unless you are comfortable publishing its name and comment.
4. The Studio page sends a notification to the already activated FormSubmit endpoint after a review is saved. Check the FormSubmit email and Spam folder if a notification is missing.

The browser uses the Supabase publishable key, which is intended for public websites. Do not put a Supabase `service_role` key in this repository. Row Level Security in `reviews.sql` keeps pending reviews private and prevents public edits or approval.

Helpful reactions are limited to one per browser storage ID and review. This discourages accidental repeat clicks but is not identity verification; comments and artist labels still require your approval.
