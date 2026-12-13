//! The desktop shell. The web app in `../src` does all the thinking; this
//! crate gives it what a webview cannot do itself: spawn the user's `claude`,
//! `codex` and `gh` (and `git`, only to refresh research clones).

mod commands;

use tauri::Manager;

// Keep this command synchronous: Tauri runs it on the main thread, as AppKit requires.
#[cfg(target_os = "macos")]
#[tauri::command]
fn set_dock_icon(png: Option<Vec<u8>>) -> Result<(), &'static str> {
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;

    let main = MainThreadMarker::new().ok_or("Dock icons require the main thread")?;
    // `tauri dev` launches a bare executable, so it has no bundle icon to restore.
    let bytes = png.as_deref().or_else(|| {
        tauri::is_dev().then_some(include_bytes!("../icons/source-macos.png").as_slice())
    });
    let image = match bytes {
        Some(bytes) => Some(
            NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(bytes))
                .ok_or("Could not decode the Dock icon")?,
        ),
        None => None,
    };
    // SAFETY: AppKit explicitly accepts nil to restore the original application icon.
    unsafe { NSApplication::sharedApplication(main).setApplicationIconImage(image.as_deref()) };
    Ok(())
}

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

/// WebKit ships with "Check Spelling While Typing" off for the whole app,
/// which the draft's `spellcheck` attribute cannot override. Registered as a
/// default, so a writer who turns it off (Option-right-click, Spelling and
/// Grammar) keeps that choice.
#[cfg(target_os = "macos")]
fn check_spelling_while_typing() {
    use objc2_foundation::{NSDictionary, NSNumber, NSString, NSUserDefaults};
    let key = NSString::from_str("WebContinuousSpellCheckingEnabled");
    let on = NSNumber::new_bool(true);
    let defaults = NSDictionary::from_slices(&[&*key], &[on.as_ref()]);
    unsafe { NSUserDefaults::standardUserDefaults().registerDefaults(&defaults) };
}

pub fn run() {
    #[cfg(target_os = "macos")]
    check_spelling_while_typing();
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
            #[cfg(target_os = "macos")]
            set_dock_icon,
        ])
        .run(tauri::tauri_build_context!())
        .expect("error while running stet");
}
