//! Punto de entrada de la biblioteca de `markleaf`.
//!
//! Fase 1: solo se registran los plugins base de Tauri (diálogos nativos y
//! apertura de enlaces). Los comandos de archivos, imágenes y configuración
//! se añadirán en la Fase 2.

/// Arranca la aplicación de escritorio Tauri.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("error al iniciar markleaf");
}
