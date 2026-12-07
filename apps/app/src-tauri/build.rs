fn main() {
    // Generate the context in the build script rather than with
    // `tauri::generate_context!`, so an icon or tauri.conf.json change is
    // picked up by the next `tauri dev` instead of waiting for the crate
    // to recompile for some other reason.
    let attributes = tauri_build::Attributes::new().codegen(tauri_build::CodegenContext::new());
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}
