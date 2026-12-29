#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod net;

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;

const DB_FILENAME: &str = "pantaumy-local-db.json";

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalDbStatus {
    provider: String,
    file_path: String,
    exists: bool,
    size_bytes: u64,
}

fn detect_cloud_folder() -> (String, PathBuf) {
    // 1. Prefer Microsoft OneDrive folder on Windows if configured
    for var in ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"] {
        if let Ok(val) = std::env::var(var) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                let candidate = PathBuf::from(trimmed);
                if candidate.exists() {
                    return ("onedrive".to_string(), candidate.join("PantauMY"));
                }
            }
        }
    }

    // 2. Check Google Drive for Desktop common mount points
    let g_drive = PathBuf::from(r"G:\My Drive");
    if g_drive.exists() {
        return ("google_drive".to_string(), g_drive.join("PantauMY"));
    }

    if let Some(home) = dirs::home_dir() {
        let g_home = home.join("Google Drive");
        if g_home.exists() {
            return ("google_drive".to_string(), g_home.join("PantauMY"));
        }
    }

    // 3. Fallback to OS local application data directory
    let local_base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    ("local".to_string(), local_base.join("PantauMY"))
}

fn resolve_db_path() -> (String, PathBuf) {
    let (provider, dir) = detect_cloud_folder();
    (provider, dir.join(DB_FILENAME))
}

#[tauri::command]
fn get_db_status() -> LocalDbStatus {
    let (provider, path) = resolve_db_path();
    let metadata = fs::metadata(&path).ok();
    LocalDbStatus {
        provider,
        file_path: path.to_string_lossy().to_string(),
        exists: metadata.is_some(),
        size_bytes: metadata.map(|m| m.len()).unwrap_or(0),
    }
}

#[tauri::command]
fn load_local_db() -> Result<Option<String>, String> {
    let (_, path) = resolve_db_path();
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(&path)
        .map(Some)
        .map_err(|e| format!("Failed to read {}: {}", path.display(), e))
}

/// OneDrive and Google Drive briefly lock files while syncing, so retry a few times.
fn replace_file(from: &Path, to: &Path) -> std::io::Result<()> {
    for _ in 0..4 {
        if fs::rename(from, to).is_ok() {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(150));
    }
    fs::rename(from, to)
}

#[tauri::command]
fn save_local_db(json_content: String) -> Result<LocalDbStatus, String> {
    // Validate JSON payload before writing to cloud-synced folder
    let parsed: serde_json::Value = serde_json::from_str(&json_content)
        .map_err(|e| format!("Invalid JSON database payload: {}", e))?;
    if !parsed.is_object() {
        return Err("Database payload must be a JSON object.".to_string());
    }

    let (provider, path) = resolve_db_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directory {}: {}", parent.display(), e))?;
    }

    let formatted = serde_json::to_string_pretty(&parsed)
        .map_err(|e| format!("Failed to serialize database JSON: {}", e))?;

    // Write atomically via a temporary file inside the same folder
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, formatted.as_bytes())
        .map_err(|e| format!("Failed to write temp file: {}", e))?;
    if let Err(e) = replace_file(&tmp_path, &path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Failed to replace {}: {}", path.display(), e));
    }

    let size_bytes = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    Ok(LocalDbStatus {
        provider,
        file_path: path.to_string_lossy().to_string(),
        exists: true,
        size_bytes,
    })
}

/// Downloads a news page for the app, because a web page may not read other sites.
#[tauri::command]
async fn http_get(
    client: tauri::State<'_, reqwest::Client>,
    url: String,
    accept: String,
    user_agent: String,
) -> Result<net::Page, String> {
    net::get(&client, &url, &accept, &user_agent).await
}

const DOWNLOADS: &str = "https://github.com/Azim-Rasdi/MYPolical-news-scrubber/releases/download/";

/// Opens a new version's download in the user's browser. Nothing else can be opened this way.
#[tauri::command]
fn open_download(url: String) -> Result<(), String> {
    let safe = |c: char| c.is_ascii_alphanumeric() || "._-/".contains(c);
    match url.strip_prefix(DOWNLOADS) {
        Some(file) if file.chars().all(safe) && !file.contains("..") => {
            open::that_detached(&url).map_err(|e| e.to_string())
        }
        _ => Err("Not a PantauMY download.".to_string()),
    }
}

fn main() {
    tauri::Builder::default()
        .manage(net::client().expect("could not set up downloads"))
        .invoke_handler(tauri::generate_handler![
            get_db_status,
            load_local_db,
            save_local_db,
            http_get,
            open_download
        ])
        .run(tauri::generate_context!())
        .expect("error while running PantauMY desktop application");
}
