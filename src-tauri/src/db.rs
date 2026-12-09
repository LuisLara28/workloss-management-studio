//! Single-connection SQLite access. Every query from the UI goes through this module.

use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{params_from_iter, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value as JsonValue};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

pub type Row = Map<String, JsonValue>;

#[derive(Debug, Deserialize)]
pub struct Statement {
    pub sql: String,
    #[serde(default)]
    pub params: Vec<JsonValue>,
}

#[derive(Debug, Serialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct ExecResult {
    pub rows_affected: u64,
    pub last_insert_id: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbInfo {
    pub db_path: String,
    pub data_dir: String,
    pub backups_dir: String,
    pub attachments_dir: String,
    pub size_bytes: u64,
    pub sqlite_version: String,
}

pub struct DbState {
    conn: Mutex<Option<Connection>>,
    pub db_path: PathBuf,
    pub data_dir: PathBuf,
}

impl DbState {
    pub fn open(data_dir: PathBuf) -> Result<Self, String> {
        std::fs::create_dir_all(&data_dir).map_err(err)?;
        std::fs::create_dir_all(data_dir.join("backups")).map_err(err)?;
        std::fs::create_dir_all(data_dir.join("attachments")).map_err(err)?;
        let db_path = data_dir.join("workloss.db");
        let conn = open_connection(&db_path).map_err(err)?;
        Ok(Self { conn: Mutex::new(Some(conn)), db_path, data_dir })
    }

    pub fn lock(&self) -> Result<MutexGuard<'_, Option<Connection>>, String> {
        self.conn.lock().map_err(|_| "database lock poisoned".to_string())
    }

    pub fn backups_dir(&self) -> PathBuf {
        self.data_dir.join("backups")
    }
}

pub fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

pub fn open_connection(path: &Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    Ok(conn)
}

fn json_to_sql(value: &JsonValue, previous: &[ExecResult]) -> Result<SqlValue, String> {
    Ok(match value {
        JsonValue::Null => SqlValue::Null,
        JsonValue::Bool(b) => SqlValue::Integer(i64::from(*b)),
        JsonValue::Number(n) => match n.as_i64() {
            Some(i) => SqlValue::Integer(i),
            None => SqlValue::Real(n.as_f64().unwrap_or(0.0)),
        },
        JsonValue::String(s) => SqlValue::Text(s.clone()),
        JsonValue::Object(obj) if obj.contains_key("$insertId") => {
            let index = obj
                .get("$insertId")
                .and_then(JsonValue::as_u64)
                .ok_or("$insertId must be a statement index")? as usize;
            let result = previous
                .get(index)
                .ok_or_else(|| format!("$insertId {index} refers to a statement that has not run"))?;
            SqlValue::Integer(result.last_insert_id)
        }
        other => SqlValue::Text(other.to_string()),
    })
}

fn sql_to_json(value: ValueRef<'_>) -> JsonValue {
    match value {
        ValueRef::Null => JsonValue::Null,
        ValueRef::Integer(i) => JsonValue::from(i),
        ValueRef::Real(f) => serde_json::Number::from_f64(f)
            .map(JsonValue::Number)
            .unwrap_or(JsonValue::Null),
        ValueRef::Text(t) => JsonValue::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(b) => JsonValue::Array(b.iter().map(|x| JsonValue::from(*x)).collect()),
    }
}

fn bind(params: &[JsonValue], previous: &[ExecResult]) -> Result<Vec<SqlValue>, String> {
    params.iter().map(|p| json_to_sql(p, previous)).collect()
}

pub fn select(conn: &Connection, sql: &str, params: &[JsonValue]) -> Result<Vec<Row>, String> {
    let mut stmt = conn.prepare_cached(sql).map_err(err)?;
    let names: Vec<String> = stmt.column_names().into_iter().map(String::from).collect();
    let values = bind(params, &[])?;
    let mut rows = stmt.query(params_from_iter(values)).map_err(err)?;
    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(err)? {
        let mut map = Map::with_capacity(names.len());
        for (i, name) in names.iter().enumerate() {
            map.insert(name.clone(), sql_to_json(row.get_ref(i).map_err(err)?));
        }
        out.push(map);
    }
    Ok(out)
}

fn execute_with(
    conn: &Connection,
    sql: &str,
    params: &[JsonValue],
    previous: &[ExecResult],
) -> Result<ExecResult, String> {
    let mut stmt = conn.prepare_cached(sql).map_err(err)?;
    let values = bind(params, previous)?;
    let changes = stmt.execute(params_from_iter(values)).map_err(err)?;
    Ok(ExecResult { rows_affected: changes as u64, last_insert_id: conn.last_insert_rowid() })
}

pub fn execute(conn: &Connection, sql: &str, params: &[JsonValue]) -> Result<ExecResult, String> {
    execute_with(conn, sql, params, &[])
}

/// Runs a multi-statement script atomically.
pub fn execute_batch(conn: &mut Connection, sql: &str) -> Result<(), String> {
    let tx = conn.transaction().map_err(err)?;
    tx.execute_batch(sql).map_err(err)?;
    tx.commit().map_err(err)
}

/// Runs a list of statements atomically. A parameter `{"$insertId": n}` is replaced with the
/// last insert id produced by statement `n` of the same list.
pub fn transaction(conn: &mut Connection, statements: &[Statement]) -> Result<Vec<ExecResult>, String> {
    let tx = conn.transaction().map_err(err)?;
    let mut results: Vec<ExecResult> = Vec::with_capacity(statements.len());
    for (i, s) in statements.iter().enumerate() {
        let result = execute_with(&tx, &s.sql, &s.params, &results)
            .map_err(|e| format!("statement {i} failed: {e}"))?;
        results.push(result);
    }
    tx.commit().map_err(err)?;
    Ok(results)
}

pub fn info(state: &DbState, conn: &Connection) -> Result<DbInfo, String> {
    let size_bytes = std::fs::metadata(&state.db_path).map(|m| m.len()).unwrap_or(0);
    let sqlite_version: String =
        conn.query_row("SELECT sqlite_version()", [], |r| r.get(0)).map_err(err)?;
    Ok(DbInfo {
        db_path: state.db_path.display().to_string(),
        data_dir: state.data_dir.display().to_string(),
        backups_dir: state.backups_dir().display().to_string(),
        attachments_dir: state.data_dir.join("attachments").display().to_string(),
        size_bytes,
        sqlite_version,
    })
}

fn timestamp() -> String {
    chrono::Local::now().format("%Y%m%d-%H%M%S").to_string()
}

/// Writes a consistent copy of the live database with `VACUUM INTO`.
pub fn backup_to(conn: &Connection, dest_dir: &Path, prefix: &str) -> Result<PathBuf, String> {
    std::fs::create_dir_all(dest_dir).map_err(err)?;
    let mut target = dest_dir.join(format!("{prefix}-{}.db", timestamp()));
    let mut n = 1;
    while target.exists() {
        target = dest_dir.join(format!("{prefix}-{}-{n}.db", timestamp()));
        n += 1;
    }
    conn.execute("VACUUM INTO ?1", [target.to_string_lossy().to_string()])
        .map_err(err)?;
    Ok(target)
}

/// Checks that a file is a healthy database created by this app.
pub fn validate_backup(source: &Path) -> Result<(), String> {
    let check = Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(err)?;
    let integrity: String =
        check.query_row("PRAGMA integrity_check", [], |r| r.get(0)).map_err(err)?;
    if integrity != "ok" {
        return Err(format!("Backup failed the integrity check: {integrity}"));
    }
    let has_schema: i64 = check
        .query_row(
            "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name IN ('schema_migrations','production_orders','settings')",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    if has_schema < 3 {
        return Err("The file is not a Workloss Management Studio database".into());
    }
    Ok(())
}

/// Replaces the live database with `source` after validating it. A safety copy of the current
/// database is written first; on any failure the original connection is reopened.
pub fn restore(state: &DbState, source: &Path) -> Result<String, String> {
    validate_backup(source)?;
    let mut guard = state.lock()?;
    let conn = guard.as_ref().ok_or("database is not open")?;
    let safety = backup_to(conn, &state.backups_dir(), "pre-restore")?;

    // Close the live connection so the file can be replaced on Windows.
    if let Some(conn) = guard.take() {
        conn.close().map_err(|(_, e)| err(e))?;
    }
    let staging = state.db_path.with_extension("restore-tmp");
    let result = (|| -> Result<(), String> {
        std::fs::copy(source, &staging).map_err(err)?;
        for suffix in ["-wal", "-shm"] {
            let side = PathBuf::from(format!("{}{suffix}", state.db_path.display()));
            if side.exists() {
                std::fs::remove_file(side).map_err(err)?;
            }
        }
        std::fs::rename(&staging, &state.db_path).map_err(err)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&staging);
    }
    *guard = Some(open_connection(&state.db_path).map_err(err)?);
    result?;
    Ok(safety.display().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Desktop write-path check of the productivity import: replays the calls written by
    /// tests/productivity-desktop-dump.test.ts (WMS_REPLAY=<dir>; run with --ignored).
    #[test]
    #[ignore]
    fn replay_dump() {
        let dir = PathBuf::from(std::env::var("WMS_REPLAY").unwrap());
        let db = dir.join("rust.db");
        let _ = std::fs::remove_file(&db);
        std::fs::copy(dir.join("schema.db"), &db).unwrap();
        let mut conn = open_connection(&db).unwrap();
        let mut files: Vec<PathBuf> = std::fs::read_dir(&dir).unwrap().flatten().map(|e| e.path()).filter(|p| p.extension().map(|e| e == "json").unwrap_or(false)).collect();
        files.sort();
        let t = std::time::Instant::now();
        for f in &files {
            let stmts: Vec<Statement> = serde_json::from_str(&std::fs::read_to_string(f).unwrap()).unwrap();
            let name = f.file_name().unwrap().to_string_lossy().to_string();
            if name.contains("execute") {
                execute(&conn, &stmts[0].sql, &stmts[0].params).unwrap_or_else(|e| panic!("{name}: {e}"));
            } else {
                transaction(&mut conn, &stmts).unwrap_or_else(|e| panic!("{name}: {e}"));
            }
        }
        println!("replayed {} calls in {:?}", files.len(), t.elapsed());
        let n: i64 = conn.query_row("SELECT (SELECT COUNT(*) FROM prod_v_oee)+(SELECT COUNT(*) FROM prod_v_events)+(SELECT COUNT(*) FROM prod_v_inspection)+(SELECT COUNT(*) FROM prod_v_rolls)+(SELECT COUNT(*) FROM prod_v_setup)", [], |r| r.get(0)).unwrap();
        let active: i64 = conn.query_row("SELECT COUNT(*) FROM prod_snapshots WHERE status = 'active'", [], |r| r.get(0)).unwrap();
        println!("active {active} records {n}");
        assert_eq!((active, n), (15, 80091));
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("wms-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn transaction_rolls_back_on_error_and_resolves_insert_ids() {
        let state = DbState::open(temp_dir("tx")).unwrap();
        let mut guard = state.lock().unwrap();
        let conn = guard.as_mut().unwrap();
        execute_batch(
            conn,
            "CREATE TABLE p (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
             CREATE TABLE c (id INTEGER PRIMARY KEY, p_id INTEGER NOT NULL REFERENCES p(id));",
        )
        .unwrap();
        let ok = transaction(
            conn,
            &[
                Statement { sql: "INSERT INTO p (name) VALUES (?)".into(), params: vec![json!("a")] },
                Statement { sql: "INSERT INTO c (p_id) VALUES (?)".into(), params: vec![json!({"$insertId": 0})] },
            ],
        )
        .unwrap();
        assert_eq!(ok.len(), 2);
        let failing = transaction(
            conn,
            &[
                Statement { sql: "INSERT INTO p (name) VALUES (?)".into(), params: vec![json!("b")] },
                Statement { sql: "INSERT INTO c (p_id) VALUES (?)".into(), params: vec![json!(999)] },
            ],
        );
        assert!(failing.is_err(), "foreign key violation must fail");
        let rows = select(conn, "SELECT count(*) AS n FROM p", &[]).unwrap();
        assert_eq!(rows[0]["n"], json!(1), "failed transaction must leave no rows");
    }

    #[test]
    fn backup_and_restore_round_trip() {
        let dir = temp_dir("backup");
        let state = DbState::open(dir.clone()).unwrap();
        {
            let mut guard = state.lock().unwrap();
            let conn = guard.as_mut().unwrap();
            execute_batch(
                conn,
                "CREATE TABLE schema_migrations (version INTEGER);
                 CREATE TABLE production_orders (id INTEGER);
                 CREATE TABLE settings (key TEXT, value TEXT);
                 INSERT INTO settings VALUES ('k', 'before');",
            )
            .unwrap();
        }
        let backup = {
            let guard = state.lock().unwrap();
            backup_to(guard.as_ref().unwrap(), &dir.join("exports"), "manual").unwrap()
        };
        {
            let guard = state.lock().unwrap();
            execute(guard.as_ref().unwrap(), "UPDATE settings SET value = 'after'", &[]).unwrap();
        }
        let safety = restore(&state, &backup).unwrap();
        assert!(Path::new(&safety).exists());
        let guard = state.lock().unwrap();
        let rows = select(guard.as_ref().unwrap(), "SELECT value FROM settings", &[]).unwrap();
        assert_eq!(rows[0]["value"], json!("before"));
    }
}
