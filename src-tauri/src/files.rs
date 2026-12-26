//! Operaciones de archivos de markleaf.
//!
//! - Lectura UTF-8 estricta y fiel: el texto devuelto conserva exactamente los
//!   bytes del archivo (saltos `\r\n`, `\n`, BOM, espacios finales, etc.).
//! - Guardado atómico: se escribe un archivo temporal en el mismo directorio,
//!   se sincroniza a disco y se renombra sobre el destino.
//! - Árbol de trabajo: solo archivos `.md` / `.markdown`, ignorando carpetas
//!   ocultas y directorios de herramientas (`.git`, `node_modules`, etc.).

use std::fs::{self, OpenOptions};
#[cfg(unix)]
use std::fs::File;
use std::io::{self, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

/// Extensiones Markdown reconocidas (sin distinguir mayúsculas).
const MARKDOWN_EXTENSIONS: [&str; 2] = ["md", "markdown"];

/// Directorios que nunca se recorren al listar el árbol de trabajo.
const IGNORED_DIR_NAMES: [&str; 10] = [
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    "target",
    "dist",
    "build",
    "coverage",
    "__pycache__",
    "$recycle.bin",
];

/// Profundidad máxima del árbol para evitar recursión descontrolada.
const MAX_TREE_DEPTH: usize = 32;

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Nodo del árbol de archivos de la carpeta de trabajo.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileNode {
    pub name: String,
    /// Ruta absoluta en disco.
    pub path: String,
    pub is_directory: bool,
    /// Solo presente en directorios (con al menos un `.md`/`.markdown` dentro).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<FileNode>>,
}

fn io_error(action: &str, path: &Path, error: io::Error) -> String {
    format!("No se pudo {action} '{}': {error}", path.display())
}

/// `true` si la ruta termina en `.md` o `.markdown` (sin distinguir mayúsculas).
pub fn is_markdown_path(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            MARKDOWN_EXTENSIONS
                .iter()
                .any(|allowed| extension.eq_ignore_ascii_case(allowed))
        })
}

fn is_ignored_directory(name: &str) -> bool {
    name.starts_with('.')
        || IGNORED_DIR_NAMES
            .iter()
            .any(|ignored| name.eq_ignore_ascii_case(ignored))
        || name.eq_ignore_ascii_case("System Volume Information")
}

/// Lee un archivo de texto UTF-8 sin modificar sus bytes.
///
/// Si el archivo no es UTF-8 válido devuelve un error en lugar de reemplazar
/// caracteres, para no corromper el contenido al volver a guardarlo.
pub fn read_text_file(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|error| io_error("leer el archivo", path, error))?;
    String::from_utf8(bytes).map_err(|_| {
        format!(
            "El archivo '{}' no es UTF-8 válido; markleaf solo abre texto UTF-8.",
            path.display()
        )
    })
}

/// Guarda texto UTF-8 de forma atómica (temporal + `sync_all` + `rename`).
pub fn write_text_file(path: &Path, content: &str) -> Result<(), String> {
    write_bytes_atomic(path, content.as_bytes())
}

/// Escribe `bytes` de forma atómica en `path`.
///
/// El archivo temporal se crea en el mismo directorio que el destino para que
/// el `rename` sea atómico incluso entre volúmenes distintos. Si algo falla, el
/// temporal se elimina y el archivo original queda intacto.
pub fn write_bytes_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = match path.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => parent,
        _ => Path::new("."),
    };

    if !parent.is_dir() {
        return Err(format!(
            "El directorio de destino '{}' no existe.",
            parent.display()
        ));
    }

    let temp_path = parent.join(temp_file_name());
    let result = (|| -> io::Result<()> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp_path)?;
        file.write_all(bytes)?;
        file.flush()?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp_path, path)?;
        Ok(())
    })();

    if let Err(error) = result {
        let _ = fs::remove_file(&temp_path);
        return Err(io_error("guardar el archivo", path, error));
    }

    // En Unix, sincronizar el directorio hace durable la entrada renombrada.
    #[cfg(unix)]
    if let Ok(directory) = File::open(parent) {
        let _ = directory.sync_all();
    }

    Ok(())
}

fn temp_file_name() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_nanos())
        .unwrap_or(0);
    let sequence = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!(".markleaf-{}-{nanos:x}-{sequence}.tmp", std::process::id())
}

/// Lista el árbol de una carpeta de trabajo.
///
/// Solo incluye archivos `.md` / `.markdown` y directorios que contengan al
/// menos un Markdown en su interior (los vacíos o solo con imágenes se omiten).
/// Se ignoran las entradas ocultas (empiezan por `.`), los enlaces simbólicos y
/// los directorios de herramientas como `.git`, `node_modules` o `target`.
/// El resultado se ordena con directorios primero y luego por nombre.
pub fn scan_folder_tree(root: &Path) -> Result<Vec<FileNode>, String> {
    let metadata = fs::metadata(root).map_err(|error| io_error("leer la carpeta", root, error))?;
    if !metadata.is_dir() {
        return Err(format!("La ruta '{}' no es una carpeta.", root.display()));
    }
    read_tree(root, 0)
}

fn read_tree(directory: &Path, depth: usize) -> Result<Vec<FileNode>, String> {
    if depth > MAX_TREE_DEPTH {
        return Ok(Vec::new());
    }

    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(_) if depth > 0 => return Ok(Vec::new()),
        Err(error) => return Err(io_error("listar la carpeta", directory, error)),
    };

    let mut nodes = Vec::new();

    for entry in entries.flatten() {
        let file_name = entry.file_name();
        let Some(name) = file_name.to_str() else {
            continue;
        };
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        // No seguir enlaces simbólicos: evita ciclos y rutas fuera de la carpeta.
        if file_type.is_symlink() {
            continue;
        }

        let entry_path = entry.path();

        if file_type.is_dir() {
            if is_ignored_directory(name) {
                continue;
            }
            let children = read_tree(&entry_path, depth + 1)?;
            if children.is_empty() {
                continue;
            }
            nodes.push(FileNode {
                name: name.to_string(),
                path: entry_path.to_string_lossy().into_owned(),
                is_directory: true,
                children: Some(children),
            });
        } else if file_type.is_file() {
            if name.starts_with('.') || !is_markdown_path(&entry_path) {
                continue;
            }
            nodes.push(FileNode {
                name: name.to_string(),
                path: entry_path.to_string_lossy().into_owned(),
                is_directory: false,
                children: None,
            });
        }
    }

    nodes.sort_by(|a, b| {
        b.is_directory
            .cmp(&a.is_directory)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.name.cmp(&b.name))
    });

    Ok(nodes)
}

/// Crea un archivo Markdown vacío. Falla si ya existe o la extensión no es válida.
pub fn create_markdown_file(path: &Path) -> Result<(), String> {
    if !is_markdown_path(path) {
        return Err(format!(
            "Solo se pueden crear archivos .md o .markdown (ruta recibida: '{}').",
            path.display()
        ));
    }

    match OpenOptions::new().write(true).create_new(true).open(path) {
        Ok(file) => {
            let _ = file.sync_all();
            Ok(())
        }
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => Err(format!(
            "Ya existe un archivo o carpeta en '{}'.",
            path.display()
        )),
        Err(error) => Err(io_error("crear el archivo", path, error)),
    }
}

/// Crea una carpeta vacía. Falla si ya existe o si el padre no existe.
pub fn create_directory(path: &Path) -> Result<(), String> {
    match fs::create_dir(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => Err(format!(
            "Ya existe un archivo o carpeta en '{}'.",
            path.display()
        )),
        Err(error) => Err(io_error("crear la carpeta", path, error)),
    }
}

/// Autoriza de forma dinámica el directorio en el `assetProtocol` de Tauri para
/// que el WebView pueda previsualizar imágenes locales (`assets/...` o rutas
/// relativas) independientemente de la unidad o carpeta donde esté el `.md`.
pub(crate) fn allow_asset_directory(app: &AppHandle, directory: &Path) {
    if directory.is_dir() {
        let _ = app.asset_protocol_scope().allow_directory(directory, true);
    }
}

#[tauri::command]
pub fn read_file(app: AppHandle, path: String) -> Result<String, String> {
    let file_path = Path::new(&path);
    let content = read_text_file(file_path)?;
    if let Some(parent) = file_path.parent() {
        allow_asset_directory(&app, parent);
    }
    Ok(content)
}

#[tauri::command]
pub fn save_file(app: AppHandle, path: String, content: String) -> Result<(), String> {
    let file_path = Path::new(&path);
    write_text_file(file_path, &content)?;
    if let Some(parent) = file_path.parent() {
        allow_asset_directory(&app, parent);
    }
    Ok(())
}

#[tauri::command]
pub fn list_folder_tree(app: AppHandle, path: String) -> Result<Vec<FileNode>, String> {
    let folder_path = Path::new(&path);
    let tree = scan_folder_tree(folder_path)?;
    allow_asset_directory(&app, folder_path);
    Ok(tree)
}

#[tauri::command]
pub fn create_file(path: String) -> Result<(), String> {
    create_markdown_file(Path::new(&path))
}

#[tauri::command]
pub fn create_folder(path: String) -> Result<(), String> {
    create_directory(Path::new(&path))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    fn write_fixture(path: &Path, content: &str) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(path, content).unwrap();
    }

    fn flatten(nodes: &[FileNode]) -> Vec<(String, bool, Vec<(String, bool)>)> {
        nodes
            .iter()
            .map(|node| {
                let children = node
                    .children
                    .as_deref()
                    .unwrap_or(&[])
                    .iter()
                    .map(|child| (child.name.clone(), child.is_directory))
                    .collect();
                (node.name.clone(), node.is_directory, children)
            })
            .collect()
    }

    #[test]
    fn read_and_write_preserve_exact_bytes_and_line_endings() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("notas.md");

        // BOM, CRLF, LF solitario, tabuladores, acentos, emoji y sin salto final.
        let content = "\u{feff}# Título\r\n\r\nPrimera línea con acentos: camión, ñandú.\nMezcla de saltos\r\n- [x] tarea 🍃\tfin";

        write_text_file(&path, content).unwrap();

        assert_eq!(fs::read(&path).unwrap(), content.as_bytes());
        assert_eq!(read_text_file(&path).unwrap(), content);
    }

    #[test]
    fn atomic_save_overwrites_existing_file_and_removes_temp_files() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("doc.md");

        write_text_file(&path, "contenido antiguo\r\n").unwrap();
        write_text_file(&path, "contenido nuevo\ncon salto LF\r\n").unwrap();

        assert_eq!(read_text_file(&path).unwrap(), "contenido nuevo\ncon salto LF\r\n");

        let entries: Vec<String> = fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(entries, vec!["doc.md".to_string()]);
    }

    #[test]
    fn atomic_save_cleans_temp_file_when_rename_fails() {
        let dir = tempdir().unwrap();
        let target_is_directory = dir.path().join("destino");
        fs::create_dir(&target_is_directory).unwrap();

        let error = write_text_file(&target_is_directory, "no debería quedar nada").unwrap_err();
        assert!(error.contains("No se pudo guardar el archivo"), "{error}");

        let entries: Vec<String> = fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(entries, vec!["destino".to_string()]);
    }

    #[test]
    fn atomic_save_fails_without_creating_directories_when_parent_is_missing() {
        let dir = tempdir().unwrap();
        let missing_parent = dir.path().join("no-existe");
        let path = missing_parent.join("doc.md");

        let error = write_text_file(&path, "hola").unwrap_err();

        assert!(error.contains("no existe"), "{error}");
        assert!(!missing_parent.exists());
    }

    #[test]
    fn read_rejects_invalid_utf8_and_missing_files() {
        let dir = tempdir().unwrap();
        let invalid = dir.path().join("latin1.md");
        fs::write(&invalid, [0x63, 0x61, 0x66, 0xE9, 0x0A]).unwrap();

        let error = read_text_file(&invalid).unwrap_err();
        assert!(error.contains("UTF-8"), "{error}");

        let missing = dir.path().join("no-existe.md");
        assert!(read_text_file(&missing).is_err());
    }

    #[test]
    fn list_folder_tree_filters_markdown_and_ignores_tool_directories() {
        let dir = tempdir().unwrap();
        let root = dir.path();

        // Archivos y carpetas que deben aparecer.
        write_fixture(&root.join("a.md"), "# A\n");
        write_fixture(&root.join("b.markdown"), "# B\n");
        write_fixture(&root.join("docs").join("guide.md"), "# Guía\n");
        write_fixture(&root.join("docs").join("nested").join("deep.MD"), "# Deep\n");
        write_fixture(&root.join("Notas").join("Zeta.md"), "# Z\n");
        write_fixture(&root.join("Notas").join("alfa.md"), "# A\n");
        write_fixture(&root.join("Notas").join("Sub").join("uno.md"), "# Uno\n");

        // Ruido que debe excluirse.
        write_fixture(&root.join("c.txt"), "texto");
        write_fixture(&root.join("imagen.png"), "png");
        write_fixture(&root.join(".oculto.md"), "# Oculto\n");
        write_fixture(&root.join(".git").join("config"), "[core]");
        write_fixture(&root.join(".git").join("nota.md"), "# No\n");
        write_fixture(&root.join("node_modules").join("pkg").join("README.md"), "# No\n");
        write_fixture(&root.join("target").join("debug").join("nota.md"), "# No\n");
        write_fixture(&root.join(".obsidian").join("workspace.md"), "# No\n");
        write_fixture(&root.join("docs").join("nested").join("ignore.txt"), "no");
        write_fixture(&root.join("vacia").join(".gitkeep"), "");
        write_fixture(&root.join("assets").join("pic.png"), "png");

        let tree = scan_folder_tree(root).unwrap();

        assert_eq!(
            flatten(&tree),
            vec![
                (
                    "docs".to_string(),
                    true,
                    vec![
                        ("nested".to_string(), true),
                        ("guide.md".to_string(), false)
                    ]
                ),
                (
                    "Notas".to_string(),
                    true,
                    vec![
                        ("Sub".to_string(), true),
                        ("alfa.md".to_string(), false),
                        ("Zeta.md".to_string(), false)
                    ]
                ),
                ("a.md".to_string(), false, vec![]),
                ("b.markdown".to_string(), false, vec![]),
            ]
        );

        // Los archivos no llevan `children`; los directorios sí.
        let file_node = &tree[2];
        assert_eq!(file_node.path, root.join("a.md").to_string_lossy());
        assert!(file_node.children.is_none());

        let docs = &tree[0];
        assert_eq!(docs.path, root.join("docs").to_string_lossy());
        let nested = &docs.children.as_ref().unwrap()[0];
        assert_eq!(nested.name, "nested");
        assert_eq!(nested.children.as_ref().unwrap()[0].name, "deep.MD");
    }

    #[test]
    fn list_folder_tree_rejects_files_and_missing_folders() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("doc.md");
        fs::write(&file, "# Doc").unwrap();

        assert!(scan_folder_tree(&file).is_err());
        assert!(scan_folder_tree(&dir.path().join("no-existe")).is_err());
    }

    #[test]
    fn create_file_and_folder_validate_names_and_collisions() {
        let dir = tempdir().unwrap();
        let folder = dir.path().join("Nueva carpeta");

        create_directory(&folder).unwrap();
        assert!(folder.is_dir());
        assert!(create_directory(&folder).unwrap_err().contains("Ya existe"));

        let md = folder.join("nota.md");
        create_markdown_file(&md).unwrap();
        assert_eq!(fs::read(&md).unwrap(), b"");
        assert!(create_markdown_file(&md).unwrap_err().contains("Ya existe"));

        let markdown = folder.join("otra.markdown");
        create_markdown_file(&markdown).unwrap();
        assert!(markdown.exists());

        let txt = folder.join("no-valido.txt");
        assert!(create_markdown_file(&txt).is_err());
        assert!(!txt.exists());

        // No se crean padres intermedios implícitamente.
        let nested = folder.join("sub").join("doc.md");
        assert!(create_markdown_file(&nested).is_err());
    }

    #[test]
    fn markdown_extension_detection_is_case_insensitive() {
        assert!(is_markdown_path(Path::new("nota.md")));
        assert!(is_markdown_path(Path::new("nota.MARKDOWN")));
        assert!(is_markdown_path(Path::new("nota.Md")));
        assert!(!is_markdown_path(Path::new("nota.txt")));
        assert!(!is_markdown_path(Path::new("md")));
    }
}
