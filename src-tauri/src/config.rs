//! Persistencia JSON de los ajustes de markleaf en `app_config_dir()`.
//!
//! Un archivo ausente, ilegible o corrupto nunca provoca un panic: se devuelven
//! los ajustes por defecto. Al guardar se crea el directorio si no existe y se
//! escribe de forma atómica.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::files::write_bytes_atomic;

/// Nombre del archivo de ajustes dentro de `app_config_dir()`.
pub const CONFIG_FILE_NAME: &str = "settings.json";
/// Máximo de elementos en cada lista de recientes.
pub const MAX_RECENTS: usize = 10;

pub const MIN_FONT_SIZE: u32 = 10;
pub const MAX_FONT_SIZE: u32 = 32;
pub const MIN_LINE_WIDTH: u32 = 480;
pub const MAX_LINE_WIDTH: u32 = 1600;

/// Tema de la interfaz: sincronizado con el SO o forzado.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum ThemePreference {
    #[default]
    System,
    Light,
    Dark,
}

/// Familia tipográfica del editor.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum FontFamilyPreference {
    #[default]
    Sans,
    Serif,
    Mono,
}

/// Ajustes persistidos. Los campos ausentes en el JSON toman su valor por defecto.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub theme: ThemePreference,
    pub font_family: FontFamilyPreference,
    /// Tamaño de fuente en píxeles (se limita a 10..=32).
    pub font_size: u32,
    /// Ancho máximo de la columna de lectura en píxeles (se limita a 480..=1600).
    pub line_width: u32,
    pub show_status_bar: bool,
    pub show_toolbar: bool,
    /// Últimos archivos abiertos, como máximo 10 (el más reciente primero).
    pub recent_files: Vec<String>,
    /// Últimas carpetas abiertas, como máximo 10 (la más reciente primero).
    pub recent_folders: Vec<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: ThemePreference::System,
            font_family: FontFamilyPreference::Sans,
            font_size: 16,
            line_width: 720,
            show_status_bar: true,
            show_toolbar: true,
            recent_files: Vec::new(),
            recent_folders: Vec::new(),
        }
    }
}

impl Settings {
    /// Devuelve unos ajustes con valores dentro de rango y como máximo 10 recientes.
    pub fn sanitized(mut self) -> Self {
        self.font_size = self.font_size.clamp(MIN_FONT_SIZE, MAX_FONT_SIZE);
        self.line_width = self.line_width.clamp(MIN_LINE_WIDTH, MAX_LINE_WIDTH);
        self.recent_files = sanitize_recents(self.recent_files);
        self.recent_folders = sanitize_recents(self.recent_folders);
        self
    }
}

fn sanitize_recents(items: Vec<String>) -> Vec<String> {
    let mut result = Vec::with_capacity(items.len().min(MAX_RECENTS));
    for item in items {
        if item.is_empty() || result.iter().any(|existing| existing == &item) {
            continue;
        }
        result.push(item);
        if result.len() == MAX_RECENTS {
            break;
        }
    }
    result
}

/// Coloca `path` al principio de la lista de recientes, sin duplicarlo y
/// recortando la lista a `MAX_RECENTS`. Devuelve `false` si la ruta está vacía.
pub fn push_recent(list: &mut Vec<String>, path: &str) -> bool {
    if path.is_empty() {
        return false;
    }
    list.retain(|existing| existing != path);
    list.insert(0, path.to_string());
    list.truncate(MAX_RECENTS);
    true
}

/// Ruta del archivo de ajustes dentro de `config_dir`.
pub fn settings_path(config_dir: &Path) -> PathBuf {
    config_dir.join(CONFIG_FILE_NAME)
}

/// Carga los ajustes desde `config_dir`.
///
/// Nunca falla: si el archivo no existe, no se puede leer, no es JSON válido o
/// contiene valores inválidos, devuelve `Settings::default()`.
pub fn load_from_dir(config_dir: &Path) -> Settings {
    let Ok(raw) = fs::read_to_string(settings_path(config_dir)) else {
        return Settings::default();
    };

    serde_json::from_str::<Settings>(&raw)
        .map(Settings::sanitized)
        .unwrap_or_default()
}

/// Guarda los ajustes de forma atómica en `config_dir/settings.json`, creando
/// el directorio si no existe. Devuelve los ajustes ya saneados que se escribieron.
pub fn save_to_dir(config_dir: &Path, settings: &Settings) -> Result<Settings, String> {
    let sanitized = settings.clone().sanitized();

    fs::create_dir_all(config_dir).map_err(|error| {
        format!(
            "No se pudo crear el directorio de configuración '{}': {error}",
            config_dir.display()
        )
    })?;

    let mut json = serde_json::to_string_pretty(&sanitized)
        .map_err(|error| format!("No se pudieron serializar los ajustes: {error}"))?;
    json.push('\n');

    write_bytes_atomic(&settings_path(config_dir), json.as_bytes())?;
    Ok(sanitized)
}

fn resolve_config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map_err(|error| format!("No se pudo resolver el directorio de configuración: {error}"))
}

fn update_recents(app: &AppHandle, path: &str, folder: bool) -> Result<Settings, String> {
    let config_dir = resolve_config_dir(app)?;
    let mut settings = load_from_dir(&config_dir);
    let list = if folder {
        &mut settings.recent_folders
    } else {
        &mut settings.recent_files
    };

    if !push_recent(list, path) {
        return Err("La ruta no puede estar vacía.".to_string());
    }

    save_to_dir(&config_dir, &settings)
}

#[tauri::command]
pub fn load_settings(app: AppHandle) -> Settings {
    match resolve_config_dir(&app) {
        Ok(config_dir) => load_from_dir(&config_dir),
        Err(_) => Settings::default(),
    }
}

#[tauri::command]
pub fn save_settings(app: AppHandle, settings: Settings) -> Result<Settings, String> {
    let config_dir = resolve_config_dir(&app)?;
    save_to_dir(&config_dir, &settings)
}

#[tauri::command]
pub fn add_recent_file(app: AppHandle, path: String) -> Result<Settings, String> {
    update_recents(&app, &path, false)
}

#[tauri::command]
pub fn add_recent_folder(app: AppHandle, path: String) -> Result<Settings, String> {
    update_recents(&app, &path, true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn settings_with_recents(files: Vec<String>, folders: Vec<String>) -> Settings {
        Settings {
            theme: ThemePreference::Dark,
            font_family: FontFamilyPreference::Serif,
            font_size: 20,
            line_width: 900,
            show_status_bar: false,
            show_toolbar: false,
            recent_files: files,
            recent_folders: folders,
        }
    }

    #[test]
    fn missing_config_returns_default_settings() {
        let dir = tempdir().unwrap();
        let config_dir = dir.path().join("no-existe");

        let settings = load_from_dir(&config_dir);

        assert_eq!(settings, Settings::default());
        assert_eq!(settings.theme, ThemePreference::System);
        assert_eq!(settings.font_family, FontFamilyPreference::Sans);
        assert_eq!(settings.font_size, 16);
        assert_eq!(settings.line_width, 720);
        assert!(settings.show_status_bar);
        assert!(settings.show_toolbar);
        assert!(settings.recent_files.is_empty());
        assert!(settings.recent_folders.is_empty());
    }

    #[test]
    fn corrupt_or_invalid_config_returns_defaults_without_panicking() {
        let dir = tempdir().unwrap();
        let path = settings_path(dir.path());

        for corrupt in [
            "{ esto no es json",
            "",
            "null",
            "[]",
            r#"{"theme":"neon"}"#,
            r#"{"fontFamily":"comic-sans"}"#,
            r#"{"fontSize":"grande"}"#,
            r#"{"recentFiles":[1,2,3]}"#,
            r#"{"showStatusBar":"sí"}"#,
        ] {
            fs::write(&path, corrupt).unwrap();
            assert_eq!(
                load_from_dir(dir.path()),
                Settings::default(),
                "contenido: {corrupt}"
            );
        }
    }

    #[test]
    fn partial_config_keeps_defaults_for_missing_fields() {
        let dir = tempdir().unwrap();
        fs::write(
            settings_path(dir.path()),
            r#"{"theme":"dark","fontSize":20,"recentFiles":["C:\\notas\\a.md"]}"#,
        )
        .unwrap();

        let settings = load_from_dir(dir.path());

        assert_eq!(settings.theme, ThemePreference::Dark);
        assert_eq!(settings.font_size, 20);
        assert_eq!(settings.recent_files, vec!["C:\\notas\\a.md".to_string()]);
        assert_eq!(settings.font_family, FontFamilyPreference::Sans);
        assert_eq!(settings.line_width, 720);
        assert!(settings.show_status_bar);
        assert!(settings.show_toolbar);
        assert!(settings.recent_folders.is_empty());
    }

    #[test]
    fn save_and_load_roundtrip_creates_directory_and_writes_camel_case_json() {
        let dir = tempdir().unwrap();
        let config_dir = dir.path().join("markleaf").join("config");
        let settings = settings_with_recents(
            vec!["C:\\notas\\uno.md".to_string()],
            vec!["C:\\notas".to_string()],
        );

        let saved = save_to_dir(&config_dir, &settings).unwrap();
        assert_eq!(saved, settings);
        assert_eq!(load_from_dir(&config_dir), settings);

        let raw = fs::read_to_string(config_dir.join(CONFIG_FILE_NAME)).unwrap();
        let json: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(json["theme"], "dark");
        assert_eq!(json["fontFamily"], "serif");
        assert_eq!(json["fontSize"], 20);
        assert_eq!(json["lineWidth"], 900);
        assert_eq!(json["showStatusBar"], false);
        assert_eq!(json["showToolbar"], false);
        assert_eq!(json["recentFiles"][0], "C:\\notas\\uno.md");
        assert_eq!(json["recentFolders"][0], "C:\\notas");

        // El guardado es atómico: no deben quedar temporales junto al JSON.
        let entries: Vec<String> = fs::read_dir(&config_dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(entries, vec![CONFIG_FILE_NAME.to_string()]);
    }

    #[test]
    fn theme_and_font_family_serialize_as_lowercase_strings() {
        let json = serde_json::to_value(Settings::default()).unwrap();
        assert_eq!(json["theme"], "system");
        assert_eq!(json["fontFamily"], "sans");

        for (raw, theme) in [
            ("system", ThemePreference::System),
            ("light", ThemePreference::Light),
            ("dark", ThemePreference::Dark),
        ] {
            let parsed: ThemePreference = serde_json::from_str(&format!("\"{raw}\"")).unwrap();
            assert_eq!(parsed, theme);
        }
        for (raw, family) in [
            ("sans", FontFamilyPreference::Sans),
            ("serif", FontFamilyPreference::Serif),
            ("mono", FontFamilyPreference::Mono),
        ] {
            let parsed: FontFamilyPreference = serde_json::from_str(&format!("\"{raw}\"")).unwrap();
            assert_eq!(parsed, family);
        }
    }

    #[test]
    fn save_sanitizes_out_of_range_values_and_truncates_recents() {
        let dir = tempdir().unwrap();
        let many_files: Vec<String> = (0..15).map(|index| format!("C:\\notas\\{index}.md")).collect();
        let many_folders: Vec<String> =
            (0..12).map(|index| format!("C:\\carpeta-{index}")).collect();
        let settings = Settings {
            font_size: 1,
            line_width: 99_999,
            recent_files: many_files,
            recent_folders: many_folders,
            ..Settings::default()
        };

        let dir_path = dir.path();
        let saved = save_to_dir(dir_path, &settings).unwrap();

        assert_eq!(saved.font_size, MIN_FONT_SIZE);
        assert_eq!(saved.line_width, MAX_LINE_WIDTH);
        assert_eq!(saved.recent_files.len(), MAX_RECENTS);
        assert_eq!(saved.recent_folders.len(), MAX_RECENTS);
        assert_eq!(saved.recent_files[0], "C:\\notas\\0.md");
        assert_eq!(saved.recent_files[9], "C:\\notas\\9.md");

        // Al recargar también se sanean valores manuales fuera de rango.
        fs::write(
            settings_path(dir_path),
            r#"{"fontSize":500,"lineWidth":10,"recentFiles":["a","a","b","c","d","e","f","g","h","i","j","k"]}"#,
        )
        .unwrap();
        let reloaded = load_from_dir(dir_path);
        assert_eq!(reloaded.font_size, MAX_FONT_SIZE);
        assert_eq!(reloaded.line_width, MIN_LINE_WIDTH);
        assert_eq!(
            reloaded.recent_files,
            vec!["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]
        );
    }

    #[test]
    fn push_recent_deduplicates_moves_to_front_and_caps_at_ten() {
        let mut list: Vec<String> = (0..MAX_RECENTS)
            .map(|index| format!("C:\\notas\\{index}.md"))
            .collect();

        // Una ruta existente pasa al principio sin duplicarse.
        assert!(push_recent(&mut list, "C:\\notas\\4.md"));
        assert_eq!(list.len(), MAX_RECENTS);
        assert_eq!(list[0], "C:\\notas\\4.md");
        assert_eq!(list.iter().filter(|item| *item == "C:\\notas\\4.md").count(), 1);

        // Una ruta nueva entra al principio y expulsa la más antigua.
        assert!(push_recent(&mut list, "C:\\notas\\nueva.md"));
        assert_eq!(list.len(), MAX_RECENTS);
        assert_eq!(list[0], "C:\\notas\\nueva.md");
        assert_eq!(list[MAX_RECENTS - 1], "C:\\notas\\8.md");
        assert!(!list.iter().any(|item| item == "C:\\notas\\9.md"));

        // Las rutas vacías se rechazan sin modificar la lista.
        let before = list.clone();
        assert!(!push_recent(&mut list, ""));
        assert_eq!(list, before);
    }
}
