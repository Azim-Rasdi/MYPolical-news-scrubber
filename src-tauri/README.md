# PantauMY Windows App (Rust / Tauri v2)

This folder contains a ready-to-build Windows desktop wrapper for **PantauMY** built with **Rust** and **Tauri v2**. It reuses the exact same frontend bundle (`../dist`) and automatically detects your local cloud-synced folder for `pantaumy-local-db.json`:

1. **Microsoft OneDrive**: `%OneDrive%\PantauMY\pantaumy-local-db.json` (also checks `OneDriveConsumer` and `OneDriveCommercial`).
2. **Google Drive for Desktop**: `G:\My Drive\PantauMY\pantaumy-local-db.json` or `%USERPROFILE%\Google Drive\PantauMY\pantaumy-local-db.json`.
3. **Fallback**: `%LOCALAPPDATA%\PantauMY\pantaumy-local-db.json`.

> Because this web IDE runs on Linux without the Windows Rust toolchain, compile the `.exe` / `.msi` installer locally on Windows.

## Prerequisites (Windows)

1. Install [Rust](https://rustup.rs/) (`rustup-init.exe`).
2. Install **Microsoft Visual Studio C++ Build Tools** (Desktop development with C++ workload).
3. Ensure **Microsoft Edge WebView2** is installed (preinstalled on Windows 11).
4. Install Node.js 20+ and the Tauri CLI:
   ```powershell
   npm install -g @tauri-apps/cli@^2
   ```

## Build Steps

From the repository root:

```powershell
# 1. Install frontend dependencies and build ../dist
npm install
npm run build

# 2. Generate Windows .ico icon from the included PNG
tauri icon public/pwa-512x512.png

# 3. Compile the Windows desktop binary (.msi and .exe setup)
tauri build
```

Built installers are placed inside `src-tauri/target/release/bundle/msi/` and `src-tauri/target/release/bundle/nsis/`.

## Development Run

Run the Express API server in one terminal and Tauri dev mode in another:

```powershell
npm run dev
# in a second terminal:
tauri dev
```

## Sharing Your Database With Android

- **Google Drive**: Use the **Save to Drive / Load from Drive** controls inside the **Saved** tab to sync `pantaumy-local-db.json` directly across Windows and Android via Google Drive API.
- **OneDrive**: On Windows, Tauri writes directly to `%OneDrive%\PantauMY\pantaumy-local-db.json`. On Android, use **Export DB JSON** / **Import DB JSON** in the **Saved** tab to pick that same file from the OneDrive app.

## Server address

The installed app has no server of its own. Set `VITE_API_BASE_URL` to your deployed PantauMY server when building, or add it as a GitHub Actions repository variable for the GitHub build. Without it the app cannot load live news.
