# PantauMY Android App (Capacitor Wrapper)

This folder packages **PantauMY** as a native Android APK/AAB using **Capacitor** while reusing the exact same web build (`../dist`). You can also install PantauMY instantly on Android right now via Chrome's **Install App / Add to Home Screen** (PWA) without compiling anything.

> Because this web IDE does not include Android Studio or the Android SDK, compile the signed `.apk` / `.aab` locally.

## Prerequisites

1. Node.js 20+
2. [Android Studio](https://developer.android.com/studio) with Android SDK 34+ and JDK 17+

## Build Steps

1. From the **repository root**, build the web bundle:
   ```bash
   npm install
   npm run build
   ```

2. From inside **`android-capacitor/`**, install Capacitor and generate the Android project:
   ```bash
   cd android-capacitor
   npm install
   npx cap add android
   npx cap sync android
   npx cap open android
   ```

3. In **Android Studio**:
   - Wait for Gradle sync to finish.
   - Connect an Android device or start an emulator and press **Run**, or use **Build → Build Bundle(s) / APK(s)** to export an `.apk` or Play Store `.aab`.

## Cloud & Local Database Sync

- **Google Drive**: Open the **Saved** tab, sign in with Google, and use **Save to Drive / Load from Drive** to sync `pantaumy-local-db.json` directly with Google Drive.
- **OneDrive / Local Storage**: Use **Export DB JSON** and **Import DB JSON** in the **Saved** tab to store or open `pantaumy-local-db.json` directly via the Android OneDrive app or Files picker.

## Backend API Note

The app works without a server: it reads the news feeds directly and shows headlines and full stories, with Chinese ones translated. AI search, Hansard and deep dives need a server and are hidden.

To turn them on, set `VITE_API_BASE_URL` to your deployed PantauMY server (for example `https://your-server.example.com`) when running `npm run build`.

For GitHub builds, add `VITE_API_BASE_URL` under **Settings → Secrets and variables → Actions → Variables**. The same variable is used by the Windows build.

## Installing updates without uninstalling

Android only updates an app in place when both versions are signed with the same key. Save one as a GitHub Actions **secret** named `ANDROID_DEBUG_KEYSTORE_BASE64`: a debug keystore (alias `androiddebugkey`, password `android`) encoded as base64. Keep a private copy, and never commit it. Without the secret, each GitHub build gets a new key.

```bash
keytool -genkeypair -keystore debug.keystore -storepass android -keypass android \
  -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10950 -dname "CN=PantauMY"
base64 -w0 debug.keystore
```
