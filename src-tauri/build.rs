fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "db_select",
            "db_execute",
            "db_execute_batch",
            "db_transaction",
            "db_info",
            "db_backup",
            "db_restore",
            "save_export",
            "attachment_save",
            "attachment_delete",
            "attachment_open",
            "productivity_list",
            "productivity_read",
            "update_check",
            "update_install",
            "ai_key_set",
            "ai_key_clear",
            "ai_key_status",
            "ai_complete",
        ]),
    ))
    .expect("failed to run tauri-build");
}
