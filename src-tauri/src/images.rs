//! Guardado de imágenes pegadas en la carpeta `assets/` junto al documento.
//!
//! El formato se detecta por la firma binaria de los bytes (nunca por el nombre)
//! y el nombre de archivo sigue el patrón
//! `imagen-YYYYMMDD-HHmmss[-n].<ext>` para evitar colisiones sin sobrescribir.

use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::Path;

use chrono::Local;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::files::allow_asset_directory;

/// Límite de sufijos `-n` probados antes de rendirse ante una carpeta llena.
const MAX_COLLISION_ATTEMPTS: u32 = 10_000;

/// Imagen pegada ya escrita en disco.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SavedImage {
    /// Nombre del archivo, p. ej. `imagen-20260102-030405.png`.
    pub file_name: String,
    /// Ruta relativa al documento con separadores `/`, lista para Markdown.
    pub relative_path: String,
    /// Ruta absoluta en disco.
    pub path: String,
}

/// Detecta PNG, JPG, WebP o GIF por su firma binaria y devuelve la extensión.
pub fn detect_image_format(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some("png")
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("jpg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("gif")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else {
        None
    }
}

fn local_timestamp() -> String {
    Local::now().format("%Y%m%d-%H%M%S").to_string()
}

/// Guarda `bytes` en `<dir_del_md>/assets/` usando un timestamp explícito.
///
/// Se separa de la fecha real para que las pruebas sean deterministas.
pub(crate) fn save_image_with_timestamp(
    markdown_path: &Path,
    bytes: &[u8],
    timestamp: &str,
) -> Result<SavedImage, String> {
    let extension = detect_image_format(bytes).ok_or_else(|| {
        "Formato de imagen no admitido. Usa PNG, JPG, WebP o GIF.".to_string()
    })?;

    let markdown_dir = markdown_path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .ok_or_else(|| {
            "El documento no tiene un directorio donde guardar la imagen.".to_string()
        })?;

    if !markdown_dir.is_dir() {
        return Err(format!(
            "El directorio del documento '{}' no existe. Guarda el documento antes de pegar imágenes.",
            markdown_dir.display()
        ));
    }

    let assets_dir = markdown_dir.join("assets");
    fs::create_dir_all(&assets_dir).map_err(|error| {
        format!(
            "No se pudo crear la carpeta '{}': {error}",
            assets_dir.display()
        )
    })?;

    let base_stem = format!("imagen-{timestamp}");

    for index in 0..=MAX_COLLISION_ATTEMPTS {
        let file_name = if index == 0 {
            format!("{base_stem}.{extension}")
        } else {
            format!("{base_stem}-{index}.{extension}")
        };
        let absolute_path = assets_dir.join(&file_name);

        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&absolute_path)
        {
            Ok(mut file) => {
                let write_result = file
                    .write_all(bytes)
                    .and_then(|()| file.flush())
                    .and_then(|()| file.sync_all());
                drop(file);

                if let Err(error) = write_result {
                    let _ = fs::remove_file(&absolute_path);
                    return Err(format!(
                        "No se pudo escribir la imagen '{}': {error}",
                        absolute_path.display()
                    ));
                }

                return Ok(SavedImage {
                    file_name: file_name.clone(),
                    relative_path: format!("assets/{file_name}"),
                    path: absolute_path.to_string_lossy().into_owned(),
                });
            }
            // Otro archivo (o proceso) ya ocupó ese nombre: probamos el siguiente sufijo.
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => {
                return Err(format!(
                    "No se pudo crear la imagen '{}': {error}",
                    absolute_path.display()
                ));
            }
        }
    }

    Err("No se encontró un nombre libre para la imagen en assets/.".to_string())
}

/// Copia una imagen existente en disco hacia `<dir_del_md>/assets/`.
pub(crate) fn import_image_with_timestamp(
    markdown_path: &Path,
    source_path: &Path,
    timestamp: &str,
) -> Result<SavedImage, String> {
    let bytes = fs::read(source_path).map_err(|error| {
        format!(
            "No se pudo leer la imagen '{}': {error}",
            source_path.display()
        )
    })?;
    save_image_with_timestamp(markdown_path, &bytes, timestamp)
}

#[tauri::command]
pub fn save_pasted_image(
    app: AppHandle,
    markdown_path: String,
    bytes: Vec<u8>,
) -> Result<SavedImage, String> {
    let md_path = Path::new(&markdown_path);
    let saved = save_image_with_timestamp(md_path, &bytes, &local_timestamp())?;
    if let Some(parent) = md_path.parent() {
        allow_asset_directory(&app, parent);
    }
    Ok(saved)
}

#[tauri::command]
pub fn import_image(
    app: AppHandle,
    markdown_path: String,
    source_path: String,
) -> Result<SavedImage, String> {
    let md_path = Path::new(&markdown_path);
    let saved = import_image_with_timestamp(md_path, Path::new(&source_path), &local_timestamp())?;
    if let Some(parent) = md_path.parent() {
        allow_asset_directory(&app, parent);
    }
    Ok(saved)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    const PNG: &[u8] = &[
        0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, b'I', b'H', b'D',
        b'R',
    ];
    const JPG: &[u8] = &[0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, b'J', b'F', b'I', b'F'];
    const GIF: &[u8] = b"GIF89a\x01\x00\x01\x00\x00\x00\x00;";
    const WEBP: &[u8] = b"RIFF\x24\x00\x00\x00WEBPVP8 \x18\x00\x00\x00";

    #[test]
    fn detects_supported_image_formats_by_signature() {
        assert_eq!(detect_image_format(PNG), Some("png"));
        assert_eq!(detect_image_format(JPG), Some("jpg"));
        assert_eq!(detect_image_format(GIF), Some("gif"));
        assert_eq!(detect_image_format(WEBP), Some("webp"));
        assert_eq!(detect_image_format(b"GIF87a\x01\x00\x01\x00"), Some("gif"));

        assert_eq!(detect_image_format(b""), None);
        assert_eq!(detect_image_format(b"hola mundo"), None);
        assert_eq!(detect_image_format(&[0xFF, 0xD8]), None);
        assert_eq!(detect_image_format(b"RIFF\x24\x00\x00\x00WAVEfmt "), None);
        assert_eq!(detect_image_format(b"RIFF\x24\x00\x00\x00WEB"), None);
    }

    #[test]
    fn local_timestamp_uses_the_expected_pattern() {
        let timestamp = local_timestamp();
        assert_eq!(timestamp.len(), 15, "{timestamp}");
        assert_eq!(timestamp.as_bytes()[8], b'-');
        assert!(timestamp
            .chars()
            .enumerate()
            .all(|(index, ch)| index == 8 || ch.is_ascii_digit()));
    }

    #[test]
    fn saves_image_in_assets_creating_the_directory() {
        let dir = tempdir().unwrap();
        let markdown = dir.path().join("notas").join("doc.md");
        fs::create_dir_all(markdown.parent().unwrap()).unwrap();

        let saved = save_image_with_timestamp(&markdown, PNG, "20260102-030405").unwrap();

        assert_eq!(saved.file_name, "imagen-20260102-030405.png");
        assert_eq!(saved.relative_path, "assets/imagen-20260102-030405.png");
        assert_eq!(
            saved.path,
            dir.path()
                .join("notas")
                .join("assets")
                .join("imagen-20260102-030405.png")
                .to_string_lossy()
        );

        let assets = dir.path().join("notas").join("assets");
        assert!(assets.is_dir());
        assert_eq!(fs::read(assets.join(&saved.file_name)).unwrap(), PNG);
    }

    #[test]
    fn saves_each_supported_extension() {
        let dir = tempdir().unwrap();
        let markdown = dir.path().join("doc.md");

        for (bytes, expected_extension) in [
            (PNG, "png"),
            (JPG, "jpg"),
            (GIF, "gif"),
            (WEBP, "webp"),
        ] {
            let saved = save_image_with_timestamp(&markdown, bytes, "20260102-030405").unwrap();
            assert!(saved.file_name.ends_with(&format!(".{expected_extension}")));
            assert_eq!(
                saved.relative_path,
                format!("assets/{}", saved.file_name)
            );
            assert_eq!(fs::read(&saved.path).unwrap(), bytes);
        }
    }

    #[test]
    fn avoids_collisions_with_incremental_suffixes() {
        let dir = tempdir().unwrap();
        let markdown = dir.path().join("doc.md");
        let assets = dir.path().join("assets");
        fs::create_dir_all(&assets).unwrap();
        fs::write(assets.join("imagen-20260102-030405.png"), b"original").unwrap();
        fs::write(assets.join("imagen-20260102-030405-1.png"), b"segundo").unwrap();

        let saved = save_image_with_timestamp(&markdown, PNG, "20260102-030405").unwrap();
        assert_eq!(saved.file_name, "imagen-20260102-030405-2.png");
        assert_eq!(saved.relative_path, "assets/imagen-20260102-030405-2.png");
        assert_eq!(fs::read(&saved.path).unwrap(), PNG);

        // No se sobrescriben los archivos previos.
        assert_eq!(
            fs::read(assets.join("imagen-20260102-030405.png")).unwrap(),
            b"original"
        );
        assert_eq!(
            fs::read(assets.join("imagen-20260102-030405-1.png")).unwrap(),
            b"segundo"
        );

        let next = save_image_with_timestamp(&markdown, JPG, "20260102-030405").unwrap();
        // Distinta extensión: el nombre base sin sufijo está libre para JPG.
        assert_eq!(next.file_name, "imagen-20260102-030405.jpg");
    }

    #[test]
    fn reuses_the_first_free_suffix_when_there_are_gaps() {
        let dir = tempdir().unwrap();
        let markdown = dir.path().join("doc.md");
        let assets = dir.path().join("assets");
        fs::create_dir_all(&assets).unwrap();
        fs::write(assets.join("imagen-20260102-030405.png"), b"original").unwrap();
        fs::write(assets.join("imagen-20260102-030405-2.png"), b"tercero").unwrap();

        let saved = save_image_with_timestamp(&markdown, PNG, "20260102-030405").unwrap();
        assert_eq!(saved.file_name, "imagen-20260102-030405-1.png");
    }

    #[test]
    fn rejects_unknown_formats_without_touching_the_disk() {
        let dir = tempdir().unwrap();
        let markdown = dir.path().join("doc.md");

        let error = save_image_with_timestamp(&markdown, b"no es una imagen", "20260102-030405")
            .unwrap_err();
        assert!(error.contains("Formato de imagen no admitido"), "{error}");
        assert!(!dir.path().join("assets").exists());
    }

    #[test]
    fn fails_when_the_document_directory_does_not_exist() {
        let dir = tempdir().unwrap();
        let markdown = dir.path().join("carpeta-inexistente").join("doc.md");

        let error = save_image_with_timestamp(&markdown, PNG, "20260102-030405").unwrap_err();
        assert!(error.contains("no existe"), "{error}");
        assert!(!dir.path().join("carpeta-inexistente").exists());

        // Un nombre sin directorio padre tampoco es válido.
        assert!(save_image_with_timestamp(Path::new("doc.md"), PNG, "20260102-030405").is_err());
    }

    #[test]
    fn writes_byte_for_byte_and_leaves_only_the_new_image() {
        let dir = tempdir().unwrap();
        let markdown = dir.path().join("doc.md");
        let saved = save_image_with_timestamp(&markdown, WEBP, "20260102-030405").unwrap();

        let entries: Vec<String> = fs::read_dir(dir.path().join("assets"))
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(entries, vec![saved.file_name.clone()]);
        assert_eq!(fs::read(&saved.path).unwrap(), WEBP);
    }

    #[test]
    fn imports_image_file_from_disk_into_assets() {
        let dir = tempdir().unwrap();
        let source_dir = tempdir().unwrap();
        let source_image = source_dir.path().join("foto original.png");
        fs::write(&source_image, PNG).unwrap();

        let markdown = dir.path().join("doc.md");
        let saved =
            import_image_with_timestamp(&markdown, &source_image, "20260102-030405").unwrap();

        assert_eq!(saved.file_name, "imagen-20260102-030405.png");
        assert_eq!(saved.relative_path, "assets/imagen-20260102-030405.png");
        assert_eq!(fs::read(&saved.path).unwrap(), PNG);

        // Si el origen no existe, devuelve error sin crear `assets/`.
        let missing = source_dir.path().join("no-existe.png");
        assert!(import_image_with_timestamp(&markdown, &missing, "20260102-030405").is_err());
    }
}
