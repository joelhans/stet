//! The desktop shell. The web app in `../src` does all the thinking; this
//! crate gives it what a webview cannot do itself: spawn the user's `claude`,
//! `codex` and `gh` (and `git`, only to refresh research clones).

mod commands;

use tauri::Manager;

/// The app was called Marginalia before it was Stet. Its store lived under the
/// old identifier; on first launch of Stet, bring it across so nobody loses
/// their notes and conversations to a rename.
fn migrate_old_store(app: &tauri::App) {
    let Ok(data_dir) = app.path().app_data_dir() else { return };
    let new_store = data_dir.join("stet.json");
    if new_store.exists() {
        return;
    }
    let Some(parent) = data_dir.parent() else { return };
    let old_store = parent.join("dev.marginalia.app").join("marginalia.json");
    if !old_store.exists() {
        return;
    }
    if let Err(e) = std::fs::create_dir_all(&data_dir).and_then(|_| std::fs::copy(&old_store, &new_store)) {
        eprintln!("could not bring the Marginalia store across: {e}");
    }
}

/// The very first launch has no saved window to restore, so it fills the
/// screen; after that the window-state plugin puts it back as it was left.
fn maximize_first_launch(app: &tauri::App) {
    let Ok(dir) = app.path().app_config_dir() else { return };
    if dir.join(tauri_plugin_window_state::DEFAULT_FILENAME).exists() {
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        if let Err(e) = window.maximize() {
            eprintln!("could not maximize the window: {e}");
        }
    }
}

pub fn run() {
    // Without this, a GUI app launched from the Dock/Finder sees only
    // /usr/bin:/bin and never finds the CLIs installed via npm, brew, or curl.
    if let Err(e) = fix_path_env::fix() {
        eprintln!("could not read the login shell PATH: {e}");
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        // Each launch reopens the window at the size and place it was closed at.
        .plugin(tauri_plugin_window_state::Builder::default().build())
        // A newer release from GitHub, checked against the public key in
        // tauri.conf.json; `process` restarts the app into it.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            migrate_old_store(app);
            maximize_first_launch(app);
            Ok(())
        })
        .manage(commands::Running::default())
        .invoke_handler(tauri::generate_handler![
            commands::run_command,
            commands::cancel_command,
            commands::detect_command,
        ])
        .run(tauri::tauri_build_context!())
        .expect("error while running stet");
}
