//! Punto de entrada de la biblioteca de `markleaf`.
//!
//! Fase 2: backend Rust de archivos, imágenes, configuración y cierre seguro.
//! El frontend invoca estos comandos a través de `src/lib/tauri.ts`.

mod config;
mod files;
mod images;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::{Emitter, Manager, State, WindowEvent};

/// Estado compartido para el cierre seguro de la ventana principal.
///
/// Mientras el frontend haya indicado cambios sin guardar, el cierre se
/// intercepta y se emite el evento [`CLOSE_REQUESTED_EVENT`]. El frontend
/// decide entonces si guarda, descarta o cancela, y solo llama a
/// `confirm_close_window` cuando es seguro cerrar.
#[derive(Clone, Default)]
pub struct CloseGuard {
    has_unsaved_changes: Arc<AtomicBool>,
    allow_close: Arc<AtomicBool>,
}

impl CloseGuard {
    /// El frontend informa de si el documento activo tiene cambios sin guardar.
    pub fn set_dirty(&self, dirty: bool) {
        self.has_unsaved_changes.store(dirty, Ordering::SeqCst);
        if dirty {
            // Cualquier permiso de cierre anterior deja de ser válido.
            self.allow_close.store(false, Ordering::SeqCst);
        }
    }

    /// `true` si debe impedirse el cierre y preguntar al frontend.
    pub fn should_intercept(&self) -> bool {
        self.has_unsaved_changes.load(Ordering::SeqCst) && !self.allow_close.load(Ordering::SeqCst)
    }

    fn allow_next_close(&self) {
        self.allow_close.store(true, Ordering::SeqCst);
    }

    fn revoke_close(&self) {
        self.allow_close.store(false, Ordering::SeqCst);
    }
}

/// Evento que Rust emite a la ventana cuando se intenta cerrar con cambios sin guardar.
pub const CLOSE_REQUESTED_EVENT: &str = "close-requested";

/// El frontend sincroniza aquí si hay cambios sin guardar.
#[tauri::command]
fn set_has_unsaved_changes(dirty: bool, guard: State<'_, CloseGuard>) {
    guard.set_dirty(dirty);
}

/// Cierra la ventana que invocó el comando tras la confirmación del frontend.
#[tauri::command]
fn confirm_close_window(
    window: tauri::WebviewWindow,
    guard: State<'_, CloseGuard>,
) -> Result<(), String> {
    guard.allow_next_close();
    if let Err(error) = window.close() {
        guard.revoke_close();
        return Err(format!("No se pudo cerrar la ventana: {error}"));
    }
    Ok(())
}

/// Arranca la aplicación de escritorio Tauri.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let guard = CloseGuard::default();
            // La misma instancia (Arc internos) se comparte con el manejador de eventos.
            app.manage(guard.clone());

            if let Some(window) = app.get_webview_window("main") {
                let guard_for_event = guard.clone();
                let window_for_event = window.clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        if guard_for_event.should_intercept() {
                            api.prevent_close();
                            let _ = window_for_event.emit(CLOSE_REQUESTED_EVENT, ());
                        }
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            files::read_file,
            files::save_file,
            files::list_folder_tree,
            files::create_file,
            files::create_folder,
            images::save_pasted_image,
            images::import_image,
            config::load_settings,
            config::save_settings,
            config::add_recent_file,
            config::add_recent_folder,
            set_has_unsaved_changes,
            confirm_close_window,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar markleaf");
}

#[cfg(test)]
mod tests {
    use super::CloseGuard;

    #[test]
    fn close_guard_only_intercepts_when_there_are_unsaved_changes() {
        let guard = CloseGuard::default();
        assert!(!guard.should_intercept());

        guard.set_dirty(true);
        assert!(guard.should_intercept());

        // Tras la confirmación del frontend, el siguiente intento de cierre pasa.
        guard.allow_next_close();
        assert!(!guard.should_intercept());

        // Si el cierre no llega a producirse, se vuelve a interceptar.
        guard.revoke_close();
        assert!(guard.should_intercept());

        // Sin cambios pendientes, el cierre no se intercepta.
        guard.set_dirty(false);
        assert!(!guard.should_intercept());
    }

    #[test]
    fn marking_dirty_again_revokes_a_previous_close_allowance() {
        let guard = CloseGuard::default();
        guard.set_dirty(true);
        guard.allow_next_close();
        assert!(!guard.should_intercept());

        guard.set_dirty(true);
        assert!(guard.should_intercept());
    }

    #[test]
    fn clean_guard_never_intercepts() {
        let guard = CloseGuard::default();
        for _ in 0..3 {
            assert!(!guard.should_intercept());
        }
    }
}
