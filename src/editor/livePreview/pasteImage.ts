/**
 * Pegado de imágenes desde el portapapeles.
 *
 * Intercepta el evento `paste`, guarda cada imagen con el comando Rust
 * `save_pasted_image` en `<carpeta_del_md>/assets/` e inserta el Markdown
 * `![alt](assets/...)`. Si el documento aún no está guardado, avisa en español
 * sin insertar ninguna ruta rota.
 */

import { syntaxTree } from "@codemirror/language";
import type { EditorState, Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { t } from "../../i18n";
import { savePastedImage, showMessage } from "../../lib/tauri";
import type { SavedImage } from "../../types/editor";
import type { CommandTarget } from "../commands";
import { documentPathOf } from "../documentInfo";

/** Archivo de imagen del portapapeles (mínimo necesario para leer sus bytes). */
export interface ImageFile {
  type: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** Dependencias inyectables para poder probar el flujo sin Tauri. */
export interface ImagePasteDeps {
  saveImage(documentPath: string, bytes: Uint8Array): Promise<SavedImage>;
  showMessage(message: string): Promise<void> | void;
}

const defaultImagePasteDeps: ImagePasteDeps = {
  saveImage: (documentPath, bytes) => savePastedImage(documentPath, bytes),
  showMessage: (message) => showMessage(message),
};

function isImageType(type: string): boolean {
  return type.startsWith("image/");
}

/** Extrae los archivos de imagen de un portapapeles. */
export function extractImageFiles(clipboard: DataTransfer | null | undefined): ImageFile[] {
  if (!clipboard) {
    return [];
  }

  const files: ImageFile[] = [];
  for (const item of Array.from(clipboard.items ?? [])) {
    if (item.kind === "file" && isImageType(item.type)) {
      const file = item.getAsFile();
      if (file) {
        files.push(file);
      }
    }
  }

  if (files.length === 0) {
    for (const file of Array.from(clipboard.files ?? [])) {
      if (isImageType(file.type)) {
        files.push(file);
      }
    }
  }

  return files;
}

/** Markdown de imagen con un texto alternativo seguro (sin `[`, `]` ni `|` que rompan tablas). */
export function imageMarkdown(alt: string, relativePath: string): string {
  const safeAlt = alt.replace(/[[\]|]/g, "").trim() || t("editor.image.alt");
  return `![${safeAlt}](${relativePath})`;
}

function isInsideTable(state: EditorState, pos: number): boolean {
  let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(
    state,
  ).resolveInner(pos, -1);
  while (node) {
    if (node.name === "Table") {
      return true;
    }
    node = node.parent;
  }
  return false;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Guarda los archivos y inserta su Markdown en la selección actual.
 * Devuelve `true` si se insertó al menos una imagen.
 */
export async function pasteImageFiles(
  target: CommandTarget,
  files: readonly ImageFile[],
  deps: ImagePasteDeps = defaultImagePasteDeps,
): Promise<boolean> {
  if (files.length === 0 || !target.dispatch) {
    return false;
  }

  const documentPath = documentPathOf(target.state);
  if (!documentPath) {
    await deps.showMessage(t("editor.pasteImage.unsaved"));
    return false;
  }

  const { from, to } = target.state.selection.main;
  const selectedText = target.state.sliceDoc(from, to);
  const markdown: string[] = [];

  for (const [index, file] of files.entries()) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const saved = await deps.saveImage(documentPath, bytes);
      // El texto seleccionado solo se usa como alt de la primera imagen.
      markdown.push(imageMarkdown(index === 0 ? selectedText : "", saved.relativePath));
    } catch (error) {
      await deps.showMessage(`${t("editor.pasteImage.error")} ${describeError(error)}`);
    }
  }

  if (markdown.length === 0) {
    return false;
  }

  const separator = isInsideTable(target.state, from) ? " " : "\n\n";
  const insert = markdown.join(separator);
  target.dispatch(
    target.state.update({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      userEvent: "input.paste",
      scrollIntoView: true,
    }),
  );
  return true;
}

/** Handler DOM de `paste` para imágenes. */
export function imagePasteHandler(deps: ImagePasteDeps = defaultImagePasteDeps): Extension {
  return EditorView.domEventHandlers({
    paste(event, view) {
      const files = extractImageFiles(event.clipboardData);
      if (files.length === 0) {
        return false;
      }

      event.preventDefault();
      void pasteImageFiles(
        { state: view.state, dispatch: (transaction) => view.dispatch(transaction) },
        files,
        deps,
      );
      return true;
    },
  });
}
