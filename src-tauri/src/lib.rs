mod ai;
mod db;
mod productivity;
mod updates;

use db::{err, DbInfo, DbState, ExecResult, Row, Statement};
use serde_json::Value as JsonValue;
use std::path::PathBuf;
use tauri::{Manager, State};

#[tauri::command]
async fn db_select(state: State<'_, DbState>, sql: String, params: Vec<JsonValue>) -> Result<Vec<Row>, String> {
    let guard = state.lock()?;
    db::select(guard.as_ref().ok_or("database is not open")?, &sql, &params)
}

#[tauri::command]
async fn db_execute(state: State<'_, DbState>, sql: String, params: Vec<JsonValue>) -> Result<ExecResult, String> {
    let guard = state.lock()?;
    db::execute(guard.as_ref().ok_or("database is not open")?, &sql, &params)
}

#[tauri::command]
async fn db_execute_batch(state: State<'_, DbState>, sql: String) -> Result<(), String> {
    let mut guard = state.lock()?;
    db::execute_batch(guard.as_mut().ok_or("database is not open")?, &sql)
}

#[tauri::command]
async fn db_transaction(state: State<'_, DbState>, statements: Vec<Statement>) -> Result<Vec<ExecResult>, String> {
    let mut guard = state.lock()?;
    db::transaction(guard.as_mut().ok_or("database is not open")?, &statements)
}

#[tauri::command]
async fn db_info(state: State<'_, DbState>) -> Result<DbInfo, String> {
    let guard = state.lock()?;
    db::info(&state, guard.as_ref().ok_or("database is not open")?)
}

/// Creates a backup in `dest_dir` (or the default backups folder) and returns its path.
#[tauri::command]
async fn db_backup(state: State<'_, DbState>, dest_dir: Option<String>) -> Result<String, String> {
    let dir = dest_dir.map(PathBuf::from).unwrap_or_else(|| state.backups_dir());
    let guard = state.lock()?;
    let path = db::backup_to(guard.as_ref().ok_or("database is not open")?, &dir, "workloss-backup")?;
    Ok(path.display().to_string())
}

/// Restores a backup file and returns the path of the automatic safety copy.
#[tauri::command]
async fn db_restore(state: State<'_, DbState>, source: String) -> Result<String, String> {
    db::restore(&state, &PathBuf::from(source))
}

const EXPORT_EXTENSIONS: [&str; 4] = ["csv", "xlsx", "pdf", "json"];

fn percent_decode(input: &str) -> Result<String, String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).map_err(err)?;
            out.push(u8::from_str_radix(hex, 16).map_err(err)?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(err)
}

/// Writes an export (CSV, Excel, PDF) chosen by the user in a save dialog. The body is raw bytes;
/// the target path travels URL-encoded in the `x-path` header. Only export extensions are allowed.
#[tauri::command]
async fn save_export(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let encoded = request
        .headers()
        .get("x-path")
        .and_then(|v| v.to_str().ok())
        .ok_or("missing x-path header")?;
    let path = PathBuf::from(percent_decode(encoded)?);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if !EXPORT_EXTENSIONS.contains(&ext.as_str()) {
        return Err(format!("Exports must be one of: {}", EXPORT_EXTENSIONS.join(", ")));
    }
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw file bytes".into());
    };
    std::fs::write(&path, bytes).map_err(err)?;
    Ok(path.display().to_string())
}

fn header<'a>(request: &'a tauri::ipc::Request<'_>, name: &str) -> Result<&'a str, String> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("missing {name} header"))
}

fn attachments_root(state: &DbState) -> PathBuf {
    state.data_dir.join("attachments")
}

/// Resolves a stored relative path and refuses anything outside the attachments folder.
fn resolve_attachment(state: &DbState, stored: &str) -> Result<PathBuf, String> {
    resolve_in(&attachments_root(state), stored)
}

fn resolve_in(root: &std::path::Path, stored: &str) -> Result<PathBuf, String> {
    let rel = std::path::Path::new(stored);
    if rel.is_absolute() || rel.components().any(|c| !matches!(c, std::path::Component::Normal(_))) {
        return Err("invalid attachment path".into());
    }
    Ok(root.join(rel))
}

fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, '.' | '-' | '_' | ' ') { c } else { '_' })
        .collect();
    let trimmed = cleaned.trim().trim_start_matches('.');
    if trimmed.is_empty() { "file".into() } else { trimmed.chars().take(120).collect() }
}

/// Stores an attachment under attachments/<entity>/<id>/ and returns its relative path.
#[tauri::command]
async fn attachment_save(state: State<'_, DbState>, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let entity = header(&request, "x-entity")?;
    if !["investigation", "action", "project", "production_order"].contains(&entity) {
        return Err("invalid entity".into());
    }
    let id: i64 = header(&request, "x-id")?.parse().map_err(err)?;
    let name = sanitize_file_name(&percent_decode(header(&request, "x-name")?)?);
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw file bytes".into());
    };
    let stamp = chrono::Local::now().format("%Y%m%d%H%M%S");
    let rel = format!("{entity}/{id}/{stamp}-{name}");
    let path = resolve_attachment(&state, &rel)?;
    std::fs::create_dir_all(path.parent().ok_or("invalid path")?).map_err(err)?;
    std::fs::write(&path, bytes).map_err(err)?;
    Ok(rel)
}

#[tauri::command]
async fn attachment_delete(state: State<'_, DbState>, stored_path: String) -> Result<(), String> {
    let path = resolve_attachment(&state, &stored_path)?;
    if path.exists() {
        std::fs::remove_file(path).map_err(err)?;
    }
    Ok(())
}

/// Opens an attachment with the default program. Only files inside the attachments folder.
#[tauri::command]
async fn attachment_open(app: tauri::AppHandle, state: State<'_, DbState>, stored_path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let path = resolve_attachment(&state, &stored_path)?;
    if !path.exists() {
        return Err("The attachment file is missing".into());
    }
    app.opener().open_path(path.display().to_string(), None::<&str>).map_err(err)
}

/// Lists the files under the chosen Productivity Reports folder (names and sizes only; no links, bounded depth).
#[tauri::command]
async fn productivity_list(root: String) -> Result<Vec<productivity::FileEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || productivity::list(&root)).await.map_err(err)?
}

/// Reads one manifest.json or .csv inside a source folder of the chosen root, as raw bytes.
#[tauri::command]
async fn productivity_read(root: String, path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || productivity::read(&root, &path)).await.map_err(err)??;
    Ok(tauri::ipc::Response::new(bytes))
}

// AI Coach ----------------------------------------------------------------------------------------------------------

fn ai_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().app_local_data_dir().map_err(err)
}
fn check_id(id: &str) -> Result<(), String> {
    if ai::valid_provider_id(id) { Ok(()) } else { Err("Invalid provider id.".into()) }
}

/// Stores a provider API key in Windows Credential Manager. The key is never returned to the webview.
#[tauri::command]
fn ai_key_set(app: tauri::AppHandle, provider_id: String, key: String) -> Result<(), String> {
    check_id(&provider_id)?;
    let key = key.trim();
    if key.is_empty() || key.len() > 512 {
        return Err("Paste the whole API key (up to 512 characters).".into());
    }
    ai::key_set(&ai_dir(&app)?, &provider_id, key)
}

#[tauri::command]
fn ai_key_clear(app: tauri::AppHandle, provider_id: String) -> Result<(), String> {
    check_id(&provider_id)?;
    ai::key_clear(&ai_dir(&app)?, &provider_id)
}

/// Whether a key is stored (never the key itself).
#[tauri::command]
fn ai_key_status(app: tauri::AppHandle, provider_id: String) -> Result<bool, String> {
    check_id(&provider_id)?;
    Ok(ai::key_get(&ai_dir(&app)?, &provider_id)?.is_some())
}

/// Sends one reviewed request to the configured provider. The UI calls this only after the user pressed Send.
#[tauri::command]
async fn ai_complete(app: tauri::AppHandle, request: ai::CompletionRequest) -> Result<ai::CompletionResponse, String> {
    check_id(&request.provider_id)?;
    let key = ai::key_get(&ai_dir(&app)?, &request.provider_id)?;
    if key.is_none() && !ai::is_local(&request.endpoint) {
        return Err("No API key is stored for this provider (Settings › AI Coach). Nothing was sent.".into());
    }
    tauri::async_runtime::spawn_blocking(move || ai::complete(&request, key.as_deref())).await.map_err(err)?
}

/// Lists newer releases in the updates folder (and its direct subfolders) for the channel.
#[tauri::command]
async fn update_check(app: tauri::AppHandle, folder: String, channel: String) -> Result<updates::CheckResult, String> {
    let current = app.package_info().version.to_string();
    tauri::async_runtime::spawn_blocking(move || updates::check(std::path::Path::new(&folder), &current, &channel))
        .await
        .map_err(err)?
}

#[cfg(windows)]
fn launch_installer(installer: &std::path::Path) -> Result<(), String> {
    // Passive update: progress window only, no questions; /R reopens the app when the installation finishes.
    std::process::Command::new(installer)
        .args(["/P", "/UPDATE", "/R"])
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("The installer could not be started: {e}"))
}
#[cfg(not(windows))]
fn launch_installer(_installer: &std::path::Path) -> Result<(), String> {
    Err("In-app updates install the Windows installer; this build is not running on Windows.".into())
}

/// Verifies the release, backs up the database, closes it, starts the installer and quits so it can replace the app.
/// Returns the backup path. Nothing is installed when any step before the launch fails.
#[tauri::command]
async fn update_install(app: tauri::AppHandle, state: State<'_, DbState>, folder: String, channel: String, version: String) -> Result<String, String> {
    if !cfg!(windows) {
        return launch_installer(std::path::Path::new("")).map(|_| String::new());
    }
    let current = app.package_info().version.to_string();
    let staging = app.path().app_local_data_dir().map_err(err)?.join("update-staging");
    let v = version.clone();
    let staged = tauri::async_runtime::spawn_blocking(move || updates::stage(std::path::Path::new(&folder), &current, &channel, &v, &staging))
        .await
        .map_err(err)??;
    let backup = {
        let mut guard = state.lock()?;
        let path = db::backup_to(guard.as_ref().ok_or("database is not open")?, &state.backups_dir(), &format!("before-update-{version}"))?;
        // Closed before the installer runs so the database file is complete and released.
        *guard = None;
        path
    };
    launch_installer(&staged)?;
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        std::thread::sleep(std::time::Duration::from_millis(600));
        handle.exit(0);
    });
    Ok(backup.display().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // One app instance per user: a second launch brings the open window forward instead of opening the same
        // database twice. Registered first, as the plugin requires.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir().map_err(err)?;
            let state = DbState::open(data_dir)?;
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db_select,
            db_execute,
            db_execute_batch,
            db_transaction,
            db_info,
            db_backup,
            db_restore,
            save_export,
            attachment_save,
            attachment_delete,
            attachment_open,
            productivity_list,
            productivity_read,
            update_check,
            ai_key_set,
            ai_key_clear,
            ai_key_status,
            ai_complete,
            update_install
        ])
        .run(tauri::generate_context!())
        .expect("error while running Workloss Management Studio");
}

#[cfg(test)]
mod tests {
    use super::{percent_decode, resolve_in, sanitize_file_name};

    #[test]
    fn decodes_windows_paths_with_accents() {
        let encoded = "C%3A%5CUsers%5CJos%C3%A9%5Creporte%20diario.xlsx";
        assert_eq!(percent_decode(encoded).unwrap(), "C:\\Users\\José\\reporte diario.xlsx");
        assert!(percent_decode("%ZZ").is_err());
    }

    #[test]
    fn sanitizes_attachment_names() {
        assert_eq!(sanitize_file_name("../../evil?.png"), "_.._evil_.png");
        assert_eq!(sanitize_file_name("Foto línea 2.jpg"), "Foto línea 2.jpg");
        assert_eq!(sanitize_file_name("..."), "file");
    }

    #[test]
    fn refuses_paths_outside_the_attachments_folder() {
        let root = std::path::Path::new("/data/attachments");
        assert!(resolve_in(root, "action/3/20261201-photo.jpg").is_ok());
        assert!(resolve_in(root, "../workloss.db").is_err());
        assert!(resolve_in(root, "/etc/passwd").is_err());
        assert!(resolve_in(root, "action/../../x").is_err());
    }
}
