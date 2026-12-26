/**
 * Wrappers tipados sobre los comandos Tauri de markleaf.
 *
 * Los nombres de los comandos y de sus argumentos (camelCase en JS, snake_case
 * en Rust) coinciden con los registrados en `src-tauri/src/lib.rs`.
 */

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { message as showDialogMessage } from "@tauri-apps/plugin-dialog";
import type { FileNode, SavedImage, Settings } from "../types/editor";

/**
 * Muestra un aviso al usuario. Usa el diálogo nativo de Tauri y, si no está
 * disponible (navegador o pruebas), recurre a `window.alert`.
 */
export async function showMessage(text: string): Promise<void> {
  try {
    await showDialogMessage(text);
  } catch {
    window.alert(text);
  }
}

/** Evento emitido por Rust cuando se intenta cerrar con cambios sin guardar. */
export const CLOSE_REQUESTED_EVENT = "close-requested";

/** Lee un archivo UTF-8 tal cual está en disco (sin normalizar saltos de línea). */
export function readFile(path: string): Promise<string> {
  return invoke<string>("read_file", { path });
}

/** Guarda un archivo de forma atómica (temporal + rename) en Rust. */
export function saveFile(path: string, content: string): Promise<void> {
  return invoke<void>("save_file", { path, content });
}

/** Lista el árbol de una carpeta: solo `.md`/`.markdown`, ignorando `.git`, `node_modules`, etc. */
export function listFolderTree(path: string): Promise<FileNode[]> {
  return invoke<FileNode[]>("list_folder_tree", { path });
}

/** Crea un archivo Markdown vacío (`.md` o `.markdown`). */
export function createFile(path: string): Promise<void> {
  return invoke<void>("create_file", { path });
}

/** Crea una carpeta vacía. */
export function createFolder(path: string): Promise<void> {
  return invoke<void>("create_folder", { path });
}

/**
 * Guarda una imagen pegada en `<carpeta_del_md>/assets/`.
 * Los bytes se envían como array JSON porque `invoke` serializa los argumentos.
 */
export function savePastedImage(markdownPath: string, bytes: Uint8Array): Promise<SavedImage> {
  return invoke<SavedImage>("save_pasted_image", {
    markdownPath,
    bytes: Array.from(bytes),
  });
}

/** Carga los ajustes; si el JSON falta o está corrupto, Rust devuelve los valores por defecto. */
export function loadSettings(): Promise<Settings> {
  return invoke<Settings>("load_settings");
}

/** Guarda los ajustes saneados y devuelve los valores realmente persistidos. */
export function saveSettings(settings: Settings): Promise<Settings> {
  return invoke<Settings>("save_settings", { settings });
}

/** Añade un archivo a la lista de recientes (máximo 10, sin duplicados). */
export function addRecentFile(path: string): Promise<Settings> {
  return invoke<Settings>("add_recent_file", { path });
}

/** Añade una carpeta a la lista de recientes (máximo 10, sin duplicados). */
export function addRecentFolder(path: string): Promise<Settings> {
  return invoke<Settings>("add_recent_folder", { path });
}

/**
 * Informa a Rust de si el documento activo tiene cambios sin guardar.
 * Mientras sea `true`, el cierre de la ventana se intercepta y se emite
 * `close-requested`.
 */
export function setHasUnsavedChanges(dirty: boolean): Promise<void> {
  return invoke<void>("set_has_unsaved_changes", { dirty });
}

/** Cierra la ventana tras confirmar en el frontend que se puede cerrar. */
export function confirmCloseWindow(): Promise<void> {
  return invoke<void>("confirm_close_window");
}

/**
 * Registra la confirmación de cierre con cambios sin guardar.
 *
 * `handler` debe devolver `true` para permitir el cierre o `false` para
 * cancelarlo (por ejemplo, tras mostrar el diálogo nativo Guardar / Descartar /
 * Cancelar). Si el manejador lanza un error, la ventana permanece abierta.
 *
 * La integración completa con el estado del documento llega en la Fase 5.
 */
export async function onCloseRequested(
  handler: () => boolean | Promise<boolean>,
): Promise<UnlistenFn> {
  return listen(CLOSE_REQUESTED_EVENT, async () => {
    let allowClose = false;
    try {
      allowClose = (await handler()) === true;
    } catch (error) {
      console.error("No se pudo resolver la confirmación de cierre:", error);
      allowClose = false;
    }

    if (!allowClose) {
      return;
    }

    try {
      await confirmCloseWindow();
    } catch (error) {
      console.error("No se pudo cerrar la ventana:", error);
    }
  });
}
