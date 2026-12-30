# Jomwanje's Pro App (Android)

This Flutter client app signs into the existing Supabase client portal. It includes email/password and Google sign-in, client project conversations, Realtime chat, private file attachments, quote/payment history, receipt submissions, and referral rewards. Company/admin tools stay on the website.

The app reads the same public Supabase URL and publishable key as the website; GitHub Actions extracts them from the root `client-portal-config.js` during builds. No service-role key, Google client secret, or signing key is included in the app.

## Supabase setup

The website's portal database setup must already be complete:

1. Run `../supabase/client-portal.sql`, `../supabase/referral-rewards.sql`, and `../supabase/client-portal-upgrades.sql` in that order.
2. In Supabase **Authentication → URL Configuration → Redirect URLs**, add:
   `com.jomwanjes.client://login-callback/`
3. Keep Google sign-in enabled under **Authentication → Providers → Google**. The Google OAuth provider still uses the Supabase callback URL:
   `https://raxiidmenlhuqajxmcrl.supabase.co/auth/v1/callback`
4. Confirm the Android OAuth redirect works with a test account before distributing a release.

## GitHub Actions builds

`.github/workflows/flutter-android.yml` runs analysis and tests, generates the Android wrapper, then builds a debug APK on pushes, pull requests, or manual dispatch. Download the `jomwanje-client-debug-apk` artifact from the completed workflow for testing; debug builds are not the public release.

To publish a signed APK:

1. Generate a permanent Android upload keystore on a trusted computer. Keep a secure backup; if it is lost, future APK updates cannot use the same signing identity.
2. Add these four **repository Actions secrets** in GitHub **Settings → Secrets and variables → Actions**:
   - `ANDROID_KEYSTORE_BASE64` — the keystore file encoded as Base64
   - `ANDROID_KEY_ALIAS`
   - `ANDROID_KEY_PASSWORD`
   - `ANDROID_STORE_PASSWORD`
3. On Windows, encode the file without adding line breaks, then copy it directly to the GitHub secret field:

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\secure\android\upload-keystore.jks")) | Set-Clipboard
   ```

4. Create and push a version tag such as `v1.0.0`. The workflow builds a signed APK and attaches `jomwanje-client.apk` to the GitHub Release. Never commit the keystore or passwords.
5. Only after a signed GitHub Release asset exists should the website add a download button targeting that release. A separate website link is not added yet because no signed APK has been released.

Example keystore creation (run where a trusted JDK `keytool` is available):

```powershell
keytool -genkeypair -v -keystore upload-keystore.jks -alias jomwanje-release -keyalg RSA -keysize 2048 -validity 10000
```

## Local development

Install Flutter and Android Studio/Android SDK, then from this directory run `flutter pub get`. Generate the Android wrapper once and inject the app's deep-link/signing configuration:

```powershell
flutter create --platforms=android --org com.jomwanjes --project-name client --no-pub "$env:TEMP\client-android-scaffold"
python tool\prepare_android.py "$env:TEMP\client-android-scaffold"
flutter run --dart-define="SUPABASE_URL=https://raxiidmenlhuqajxmcrl.supabase.co" --dart-define="SUPABASE_ANON_KEY=YOUR_PUBLIC_SUPABASE_PUBLISHABLE_KEY" --dart-define="AUTH_REDIRECT_URL=com.jomwanjes.client://login-callback/"
```

Replace `YOUR_PUBLIC_SUPABASE_PUBLISHABLE_KEY` with the public publishable key from the site's `client-portal-config.js`; never use a service-role key. Android attachments are currently limited to 25 MB per file to avoid loading very large files into app memory. Payment submissions remain subject to manual verification.
