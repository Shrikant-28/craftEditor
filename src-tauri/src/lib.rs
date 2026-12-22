use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State, WebviewWindow};

pub struct AppState {
    pub db: Mutex<Connection>,
    pub db_path: PathBuf,
    pub backups_dir: PathBuf,
    pub auth_vault_path: PathBuf,
    pub active_tenant_id: Mutex<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct NoteRecord {
    pub id: String,
    pub title: String,
    pub content: String,
    pub category: String,
    pub tags: Vec<String>,
    pub is_pinned: bool,
    #[serde(default)]
    pub is_locked: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lock_hash: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub voice_recordings: Vec<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tenant_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TenantInfo {
    pub id: String,
    pub name: String,
    pub slug: String,
    #[serde(rename = "type")]
    pub tenant_type: String,
    pub role: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub id: String,
    pub email: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub picture: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AuditLogEntry {
    pub id: String,
    pub tenant_id: String,
    pub user_id: String,
    pub action: String,
    pub entity_type: String,
    pub entity_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
    pub timestamp: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveResult {
    pub success: bool,
    pub file_path: String,
    pub count: usize,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub canceled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFileInfo {
    pub file_name: String,
    pub file_path: String,
    pub size_bytes: u64,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    pub notes_count: usize,
    pub timestamp: String,
    #[serde(default)]
    pub canceled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    pub imported_count: usize,
    pub updated_count: usize,
    pub skipped_count: usize,
    pub total_notes: usize,
    pub strategy: String,
    #[serde(default)]
    pub canceled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn init_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          picture TEXT,
          created_at TEXT NOT NULL,
          last_login_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tenants (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          type TEXT NOT NULL DEFAULT 'personal',
          owner_id TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tenant_members (
          tenant_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'member',
          joined_at TEXT NOT NULL,
          PRIMARY KEY (tenant_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS notes (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          author_id TEXT NOT NULL,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'General',
          tags TEXT NOT NULL DEFAULT '[]',
          is_pinned INTEGER NOT NULL DEFAULT 0,
          is_locked INTEGER NOT NULL DEFAULT 0,
          lock_hash TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          voice_recordings TEXT NOT NULL DEFAULT '[]',
          version INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS audit_log (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          details TEXT,
          timestamp TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_notes_tenant_pinned ON notes(tenant_id, is_pinned DESC, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_tenant_ts ON audit_log(tenant_id, timestamp DESC);
        "#,
    )
    .map_err(|e| e.to_string())?;

    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT OR IGNORE INTO users (id, email, name, created_at, last_login_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params!["usr_local_owner", "local@auranotes.desktop", "Local Owner", now, now],
    )
    .map_err(|e| e.to_string())?;

    conn.execute(
        "INSERT OR IGNORE INTO tenants (id, name, slug, type, owner_id, created_at) VALUES (?1, ?2, ?3, 'personal', ?4, ?5)",
        params!["tenant_personal_default", "Personal Workspace", "personal-workspace", "usr_local_owner", now],
    )
    .map_err(|e| e.to_string())?;

    conn.execute(
        "INSERT OR IGNORE INTO tenant_members (tenant_id, user_id, role, joined_at) VALUES (?1, ?2, 'owner', ?3)",
        params!["tenant_personal_default", "usr_local_owner", now],
    )
    .map_err(|e| e.to_string())?;

    Ok(())
}

fn load_notes_for_tenant(conn: &Connection, tenant_id: &str) -> Result<Vec<NoteRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, title, content, category, tags, is_pinned, is_locked, lock_hash, created_at, updated_at, voice_recordings, tenant_id, author_id
             FROM notes WHERE tenant_id = ?1 ORDER BY is_pinned DESC, updated_at DESC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![tenant_id], |row| {
            let tags_str: String = row.get(4)?;
            let vr_str: String = row.get(10)?;
            let tags: Vec<String> = serde_json::from_str(&tags_str).unwrap_or_default();
            let voice_recordings: Vec<serde_json::Value> =
                serde_json::from_str(&vr_str).unwrap_or_default();
            let is_pinned_int: i64 = row.get(5)?;
            let is_locked_int: i64 = row.get(6)?;

            Ok(NoteRecord {
                id: row.get(0)?,
                title: row.get(1)?,
                content: row.get(2)?,
                category: row.get(3)?,
                tags,
                is_pinned: is_pinned_int != 0,
                is_locked: is_locked_int != 0,
                lock_hash: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
                voice_recordings,
                tenant_id: row.get(11)?,
                author_id: row.get(12)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut result = Vec::new();
    for item in rows {
        result.push(item.map_err(|e| e.to_string())?);
    }
    Ok(result)
}

fn save_notes_for_tenant(
    conn: &mut Connection,
    tenant_id: &str,
    notes: &[NoteRecord],
) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM notes WHERE tenant_id = ?1", params![tenant_id])
        .map_err(|e| e.to_string())?;

    for note in notes {
        let tags_json = serde_json::to_string(&note.tags).unwrap_or_else(|_| "[]".to_string());
        let vr_json =
            serde_json::to_string(&note.voice_recordings).unwrap_or_else(|_| "[]".to_string());
        tx.execute(
            "INSERT INTO notes (id, tenant_id, author_id, title, content, category, tags, is_pinned, is_locked, lock_hash, created_at, updated_at, voice_recordings, version)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 1)",
            params![
                note.id,
                tenant_id,
                note.author_id.as_deref().unwrap_or("usr_local_owner"),
                note.title,
                note.content,
                note.category,
                tags_json,
                if note.is_pinned { 1 } else { 0 },
                if note.is_locked { 1 } else { 0 },
                note.lock_hash,
                note.created_at,
                note.updated_at,
                vr_json,
            ],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn load_notes(state: State<AppState>, tenant_id: Option<String>) -> Result<Vec<NoteRecord>, String> {
    let active = state.active_tenant_id.lock().unwrap().clone();
    let target = tenant_id.unwrap_or(active);
    let conn = state.db.lock().unwrap();
    load_notes_for_tenant(&conn, &target)
}

#[tauri::command]
fn save_notes(
    state: State<AppState>,
    notes: Vec<NoteRecord>,
    tenant_id: Option<String>,
) -> Result<SaveResult, String> {
    let active = state.active_tenant_id.lock().unwrap().clone();
    let target = tenant_id.unwrap_or(active);
    let mut conn = state.db.lock().unwrap();
    save_notes_for_tenant(&mut conn, &target, &notes)?;
    Ok(SaveResult {
        success: true,
        file_path: state.db_path.to_string_lossy().to_string(),
        count: notes.len(),
    })
}

#[tauri::command]
fn export_note(title: String, content: String) -> Result<ExportResult, String> {
    let safe_name: String = title
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' { c } else { '_' })
        .collect();
    let file_name = format!(
        "{}.md",
        if safe_name.trim().is_empty() {
            "untitled-note"
        } else {
            safe_name.trim()
        }
    );

    if let Some(path) = rfd::FileDialog::new()
        .set_file_name(&file_name)
        .add_filter("Markdown", &["md"])
        .add_filter("Text", &["txt"])
        .save_file()
    {
        fs::write(&path, content).map_err(|e| e.to_string())?;
        Ok(ExportResult {
            canceled: false,
            file_path: Some(path.to_string_lossy().to_string()),
        })
    } else {
        Ok(ExportResult {
            canceled: true,
            file_path: None,
        })
    }
}

#[tauri::command]
fn tenant_list(state: State<AppState>) -> Result<Vec<TenantInfo>, String> {
    let conn = state.db.lock().unwrap();
    let mut stmt = conn
        .prepare(
            "SELECT t.id, t.name, t.slug, t.type, COALESCE(m.role, 'owner'), t.created_at
             FROM tenants t
             LEFT JOIN tenant_members m ON m.tenant_id = t.id
             ORDER BY t.created_at ASC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok(TenantInfo {
                id: row.get(0)?,
                name: row.get(1)?,
                slug: row.get(2)?,
                tenant_type: row.get(3)?,
                role: row.get(4)?,
                created_at: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut list = Vec::new();
    for item in rows {
        list.push(item.map_err(|e| e.to_string())?);
    }
    Ok(list)
}

#[tauri::command]
fn tenant_get_active(state: State<AppState>) -> Result<Option<TenantInfo>, String> {
    let active_id = state.active_tenant_id.lock().unwrap().clone();
    let list = tenant_list(state)?;
    Ok(list.into_iter().find(|t| t.id == active_id))
}

#[tauri::command]
fn tenant_switch(state: State<AppState>, tenant_id: String) -> Result<serde_json::Value, String> {
    let mut active = state.active_tenant_id.lock().unwrap();
    *active = tenant_id.clone();
    Ok(serde_json::json!({ "success": true, "tenantId": tenant_id }))
}

#[tauri::command]
fn tenant_create(state: State<AppState>, name: String) -> Result<TenantInfo, String> {
    let now = Utc::now().to_rfc3339();
    let id = format!("tenant_{}", Utc::now().timestamp_millis());
    let slug: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '-' })
        .collect();
    let conn = state.db.lock().unwrap();
    conn.execute(
        "INSERT INTO tenants (id, name, slug, type, owner_id, created_at) VALUES (?1, ?2, ?3, 'team', 'usr_local_owner', ?4)",
        params![id, name, format!("{}-{}", slug, Utc::now().timestamp()), now],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO tenant_members (tenant_id, user_id, role, joined_at) VALUES (?1, 'usr_local_owner', 'owner', ?2)",
        params![id, now],
    )
    .map_err(|e| e.to_string())?;

    Ok(TenantInfo {
        id,
        name,
        slug,
        tenant_type: "team".to_string(),
        role: "owner".to_string(),
        created_at: now,
    })
}

#[tauri::command]
fn db_get_schema_definition() -> serde_json::Value {
    let diagram = r#"erDiagram
    users ||--o{ tenants : "owns"
    users ||--o{ tenant_members : "joins"
    tenants ||--o{ tenant_members : "has_members"
    tenants ||--o{ notes : "scopes"
    tenants ||--o{ audit_log : "logs"
    notes {
        string id PK
        string tenant_id FK
        string title
        string content
        boolean is_locked
        string lock_hash
    }"#;
    serde_json::json!({
        "mermaidDiagram": diagram,
        "schemaVersion": "2.0.0-tauri-rusqlite"
    })
}

#[tauri::command]
fn db_analyze_legacy(state: State<AppState>) -> Result<serde_json::Value, String> {
    let conn = state.db.lock().unwrap();
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM notes", [], |row| row.get(0))
        .unwrap_or(0);
    Ok(serde_json::json!({
        "filePath": state.db_path.to_string_lossy().to_string(),
        "isLegacySchema": false,
        "needsMigration": false,
        "totalRecords": count,
        "tables": [],
        "recommendations": ["Tauri v2 multi-tenant SQLite schema is active and up to date."]
    }))
}

#[tauri::command]
fn db_get_audit_logs(state: State<AppState>, tenant_id: Option<String>) -> Result<Vec<AuditLogEntry>, String> {
    let active = state.active_tenant_id.lock().unwrap().clone();
    let target = tenant_id.unwrap_or(active);
    let conn = state.db.lock().unwrap();
    let mut stmt = conn
        .prepare("SELECT id, tenant_id, user_id, action, entity_type, entity_id, details, timestamp FROM audit_log WHERE tenant_id = ?1 ORDER BY timestamp DESC LIMIT 50")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![target], |row| {
            Ok(AuditLogEntry {
                id: row.get(0)?,
                tenant_id: row.get(1)?,
                user_id: row.get(2)?,
                action: row.get(3)?,
                entity_type: row.get(4)?,
                entity_id: row.get(5)?,
                details: row.get(6)?,
                timestamp: row.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut logs = Vec::new();
    for item in rows {
        logs.push(item.map_err(|e| e.to_string())?);
    }
    Ok(logs)
}

#[tauri::command]
fn backup_list(state: State<AppState>) -> Result<Vec<BackupFileInfo>, String> {
    if !state.backups_dir.exists() {
        return Ok(Vec::new());
    }
    let mut items = Vec::new();
    for entry in fs::read_dir(&state.backups_dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("json") {
            let meta = entry.metadata().map_err(|e| e.to_string())?;
            items.push(BackupFileInfo {
                file_name: entry.file_name().to_string_lossy().to_string(),
                file_path: path.to_string_lossy().to_string(),
                size_bytes: meta.len(),
                created_at: Utc::now().to_rfc3339(),
            });
        }
    }
    Ok(items)
}

#[tauri::command]
fn backup_create(state: State<AppState>, tenant_id: Option<String>) -> Result<BackupResult, String> {
    let active = state.active_tenant_id.lock().unwrap().clone();
    let target = tenant_id.unwrap_or(active);
    let notes = {
        let conn = state.db.lock().unwrap();
        load_notes_for_tenant(&conn, &target)?
    };
    let now = Utc::now().to_rfc3339();
    let default_name = format!("aura-notes-backup-{}.json", Utc::now().format("%Y-%m-%d"));

    let Some(path) = rfd::FileDialog::new()
        .set_file_name(&default_name)
        .add_filter("Aura Notes Backup", &["json"])
        .save_file()
    else {
        return Ok(BackupResult {
            success: false,
            file_path: None,
            notes_count: 0,
            timestamp: now,
            canceled: true,
            error: None,
        });
    };

    let bundle = serde_json::json!({
        "formatVersion": "1.0.0",
        "exportedAt": now,
        "tenantId": target,
        "notesCount": notes.len(),
        "notes": notes
    });
    let json = serde_json::to_string_pretty(&bundle).map_err(|e| e.to_string())?;
    fs::write(&path, &json).map_err(|e| e.to_string())?;

    let _ = fs::create_dir_all(&state.backups_dir);
    let _ = fs::write(state.backups_dir.join(&default_name), &json);

    Ok(BackupResult {
        success: true,
        file_path: Some(path.to_string_lossy().to_string()),
        notes_count: notes.len(),
        timestamp: now,
        canceled: false,
        error: None,
    })
}

#[tauri::command]
fn backup_import(
    state: State<AppState>,
    file_path: Option<String>,
    content: Option<String>,
    tenant_id: Option<String>,
    strategy: Option<String>,
) -> Result<ImportResult, String> {
    let active = state.active_tenant_id.lock().unwrap().clone();
    let target = tenant_id.unwrap_or(active);
    let strat = strategy.unwrap_or_else(|| "append".to_string());

    let (resolved_path, raw_content) = if let Some(c) = content {
        (file_path.unwrap_or_else(|| "imported.json".to_string()), c)
    } else if let Some(p) = file_path {
        let c = fs::read_to_string(&p).map_err(|e| e.to_string())?;
        (p, c)
    } else if let Some(p) = rfd::FileDialog::new()
        .add_filter("Supported Files", &["json", "md", "txt"])
        .pick_file()
    {
        let c = fs::read_to_string(&p).map_err(|e| e.to_string())?;
        (p.to_string_lossy().to_string(), c)
    } else {
        return Ok(ImportResult {
            success: false,
            file_path: None,
            imported_count: 0,
            updated_count: 0,
            skipped_count: 0,
            total_notes: 0,
            strategy: strat,
            canceled: true,
            error: None,
        });
    };

    let incoming: Vec<NoteRecord> = if resolved_path.ends_with(".md") || resolved_path.ends_with(".txt") {
        let now = Utc::now().to_rfc3339();
        vec![NoteRecord {
            id: format!("note-{}", Utc::now().timestamp_millis()),
            title: std::path::Path::new(&resolved_path)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("Imported Note")
                .to_string(),
            content: raw_content,
            category: "Imported".to_string(),
            tags: vec!["imported".to_string()],
            is_pinned: false,
            is_locked: false,
            lock_hash: None,
            created_at: now.clone(),
            updated_at: now,
            voice_recordings: Vec::new(),
            tenant_id: Some(target.clone()),
            author_id: Some("usr_local_owner".to_string()),
        }]
    } else {
        let parsed: serde_json::Value =
            serde_json::from_str(&raw_content).map_err(|e| e.to_string())?;
        if let Some(arr) = parsed.get("notes").and_then(|n| n.as_array()) {
            serde_json::from_value(serde_json::Value::Array(arr.clone()))
                .map_err(|e| e.to_string())?
        } else if parsed.is_array() {
            serde_json::from_value(parsed).map_err(|e| e.to_string())?
        } else {
            return Err("Invalid backup JSON format".to_string());
        }
    };

    let mut conn = state.db.lock().unwrap();
    let mut existing = load_notes_for_tenant(&conn, &target)?;
    let mut imported_count = 0usize;
    let mut updated_count = 0usize;

    if strat == "replace" {
        imported_count = incoming.len();
        existing = incoming;
    } else if strat == "merge" {
        for item in incoming {
            if let Some(pos) = existing.iter().position(|n| n.id == item.id) {
                existing[pos] = item;
                updated_count += 1;
            } else {
                existing.push(item);
                imported_count += 1;
            }
        }
    } else {
        for mut item in incoming {
            item.id = format!("note-{}-{}", Utc::now().timestamp_millis(), imported_count);
            existing.push(item);
            imported_count += 1;
        }
    }

    save_notes_for_tenant(&mut conn, &target, &existing)?;

    Ok(ImportResult {
        success: true,
        file_path: Some(resolved_path),
        imported_count,
        updated_count,
        skipped_count: 0,
        total_notes: existing.len(),
        strategy: strat,
        canceled: false,
        error: None,
    })
}

#[tauri::command]
fn auth_get_user(state: State<AppState>) -> Option<UserProfile> {
    if !state.auth_vault_path.exists() {
        return None;
    }
    let raw = fs::read_to_string(&state.auth_vault_path).ok()?;
    serde_json::from_str(&raw).ok()
}

#[tauri::command]
fn auth_logout(state: State<AppState>) -> serde_json::Value {
    let _ = fs::remove_file(&state.auth_vault_path);
    serde_json::json!({ "success": true })
}

#[tauri::command]
fn window_set_content_protection(window: WebviewWindow, is_protected: bool) -> Result<bool, String> {
    window
        .set_content_protected(is_protected)
        .map_err(|e| e.to_string())?;
    Ok(is_protected)
}

#[tauri::command]
fn get_running_processes() -> Vec<String> {
    #[cfg(target_os = "windows")]
    {
        if let Ok(output) = Command::new("tasklist").args(["/FO", "CSV", "/NH"]).output() {
            let stdout = String::from_utf8_lossy(&output.stdout);
            let mut procs = Vec::new();
            for line in stdout.lines() {
                if let Some(first) = line.split(',').next() {
                    let clean = first.trim_matches('"').trim();
                    if !clean.is_empty() && !procs.iter().any(|p: &String| p.eq_ignore_ascii_case(clean)) {
                        procs.push(clean.to_string());
                    }
                }
            }
            return procs;
        }
    }
    Vec::new()
}

#[tauri::command]
fn get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data dir");
            fs::create_dir_all(&data_dir)?;
            let db_path = data_dir.join("aura_notes.sqlite");
            let backups_dir = data_dir.join("backups");
            let auth_vault_path = data_dir.join("auth.vault");

            let conn = Connection::open(&db_path)?;
            init_schema(&conn).map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;

            app.manage(AppState {
                db: Mutex::new(conn),
                db_path,
                backups_dir,
                auth_vault_path,
                active_tenant_id: Mutex::new("tenant_personal_default".to_string()),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_notes,
            save_notes,
            export_note,
            tenant_list,
            tenant_get_active,
            tenant_switch,
            tenant_create,
            db_get_schema_definition,
            db_analyze_legacy,
            db_get_audit_logs,
            backup_list,
            backup_create,
            backup_import,
            auth_get_user,
            auth_logout,
            window_set_content_protection,
            get_running_processes,
            get_app_version,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
