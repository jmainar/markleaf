/**
 * Previsualización de imágenes `![alt](ruta)` como widgets.
 *
 * Se usa un `StateField` porque el widget sustituye el nodo de imagen y debe
 * convivir con otros `replace` del documento. Las imágenes remotas `https://`
 * (y `data:image/`) se cargan directamente; las locales se resuelven respecto
 * al directorio del `.md` abierto y se sirven con `convertFileSrc` de Tauri.
 * Si la ruta no se puede resolver o el archivo no existe, se muestra un
 * marcador discreto en lugar de una imagen rota.
 */

import { syntaxTree } from "@codemirror/language";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  Facet,
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  WidgetType,
  type DecorationSet,
} from "@codemirror/view";
import { t } from "../../i18n";
import { isAbsolutePath, resolveAssetPath } from "../../lib/paths";
import { documentPathOf } from "../documentInfo";
import { isInsideRenderedTable, isRangeActive, type TextRange } from "./activeRanges";

export type ImageKind = "remote" | "local" | "placeholder";
export type ImagePlaceholderReason = "empty" | "unsupported" | "no-document" | "invalid-path";

export interface ImageSource {
  kind: ImageKind;
  /** URL lista para `img.src`, o `null` si se muestra un marcador. */
  src: string | null;
  alt: string;
  /** Destino tal como aparece en el Markdown. */
  destination: string;
  /** Ruta absoluta resuelta (solo imágenes locales). */
  path: string | null;
  reason: ImagePlaceholderReason | null;
}

/** Imagen encontrada en el documento y su origen resuelto. */
export interface ImagePreview {
  from: number;
  to: number;
  source: ImageSource;
}

export type FileSourceConverter = (path: string) => string | null;

const IMAGE_RE = /^!\[([^\]]*)\]\(([\s\S]*)\)$/;

/** Convierte una ruta absoluta en una URL cargable por el webview. */
function defaultConvertFileSrc(path: string): string | null {
  try {
    return convertFileSrc(path);
  } catch {
    // Fuera de Tauri (navegador o pruebas) no hay protocolo de archivos.
    return null;
  }
}

/** Facet que permite inyectar el conversor (útil en pruebas). */
export const imageSourceConverter = Facet.define<FileSourceConverter, FileSourceConverter>({
  combine: (values) => values[0] ?? defaultConvertFileSrc,
});

/** Extrae `alt` y destino de la sintaxis `![alt](destino "título")`. */
export function parseImageSyntax(text: string): { alt: string; destination: string } | null {
  const match = IMAGE_RE.exec(text);
  if (!match) {
    return null;
  }

  const alt = match[1] ?? "";
  const inner = (match[2] ?? "").trim();
  let destination: string;

  if (inner.startsWith("<")) {
    const end = inner.indexOf(">");
    if (end < 0) {
      return null;
    }
    destination = inner.slice(1, end);
  } else {
    // El destino termina en el primer espacio (el resto es el título).
    destination = inner.split(/\s+/)[0] ?? "";
  }

  return { alt, destination };
}

function placeholder(
  alt: string,
  destination: string,
  reason: ImagePlaceholderReason,
  path: string | null = null,
): ImageSource {
  return { kind: "placeholder", src: null, alt, destination, path, reason };
}

/**
 * Resuelve el destino de una imagen a una fuente cargable.
 *
 * - `https://` y `data:image/` se usan tal cual.
 * - Las rutas locales se resuelven desde el directorio del documento (con
 *   soporte de `%20`, `<...>` y separadores Windows/POSIX).
 * - Sin documento guardado, solo se resuelven rutas absolutas.
 */
export function resolveImageSource(
  documentPath: string | null,
  destination: string,
  convert: FileSourceConverter,
): ImageSource {
  const trimmed = destination.trim();
  if (trimmed.length === 0) {
    return placeholder("", "", "empty");
  }

  if (/^data:image\//i.test(trimmed) || /^https:\/\//i.test(trimmed)) {
    return { kind: "remote", src: trimmed, alt: "", destination: trimmed, path: null, reason: null };
  }

  // Otros esquemas (`http:`, `file:`, `javascript:`…) no se cargan, salvo unidades de Windows (`C:\`).
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^[a-z]:[\\/]/i.test(trimmed)) {
    return placeholder("", trimmed, "unsupported");
  }

  const resolved = resolveAssetPath(documentPath ?? "", trimmed);
  if (!resolved) {
    return placeholder("", trimmed, "invalid-path");
  }
  if (!isAbsolutePath(resolved)) {
    return placeholder("", trimmed, "no-document");
  }

  const src = convert(resolved);
  if (!src) {
    return placeholder("", trimmed, "invalid-path", resolved);
  }

  return { kind: "local", src, alt: "", destination: trimmed, path: resolved, reason: null };
}

/** Calcula qué imágenes se sustituyen y con qué fuente. */
export function computeImagePreview(
  state: EditorState,
  ranges: readonly TextRange[],
  convert: FileSourceConverter = state.facet(imageSourceConverter),
): ImagePreview[] {
  const previews: ImagePreview[] = [];
  const documentPath = documentPathOf(state);
  const tree = syntaxTree(state);
  const visited = new Set<string>();

  for (const range of ranges) {
    tree.iterate({
      from: range.from,
      to: range.to,
      enter(node) {
        if (node.name !== "Image") {
          return;
        }
        const key = `${node.from}:${node.to}`;
        if (visited.has(key) || isInsideRenderedTable(state, node.node)) {
          return;
        }
        visited.add(key);

        if (isRangeActive(state, node.from, node.to)) {
          return;
        }
        if (state.doc.lineAt(node.from).to < node.to) {
          return;
        }

        const parsed = parseImageSyntax(state.sliceDoc(node.from, node.to));
        if (!parsed) {
          return;
        }

        const source = resolveImageSource(documentPath, parsed.destination, convert);
        previews.push({ from: node.from, to: node.to, source: { ...source, alt: parsed.alt } });
      },
    });
  }

  return previews;
}

function placeholderReasonText(source: ImageSource): string {
  return source.reason === "no-document"
    ? t("editor.image.noDocument")
    : t("editor.image.unavailable");
}

export function createImagePlaceholder(source: ImageSource): HTMLElement {
  const wrapper = document.createElement("span");
  wrapper.className = "cm-lp-image-placeholder";

  const badge = document.createElement("span");
  badge.className = "cm-lp-image-badge";
  badge.textContent = "IMG";
  badge.setAttribute("aria-hidden", "true");

  const label = document.createElement("span");
  label.className = "cm-lp-image-label";
  label.textContent = source.alt || source.destination || t("editor.image.alt");

  wrapper.append(badge, label);
  if (source.path) {
    const path = document.createElement("span");
    path.className = "cm-lp-image-path";
    path.textContent = source.path;
    wrapper.append(path);
  }

  const title = `${placeholderReasonText(source)}${source.destination ? `: ${source.destination}` : ""}`;
  wrapper.title = title;
  wrapper.setAttribute("aria-label", title);
  return wrapper;
}

class ImagePlaceholderWidget extends WidgetType {
  constructor(private readonly source: ImageSource) {
    super();
  }

  override eq(other: ImagePlaceholderWidget): boolean {
    return (
      other instanceof ImagePlaceholderWidget &&
      other.source.destination === this.source.destination &&
      other.source.reason === this.source.reason &&
      other.source.alt === this.source.alt
    );
  }

  override toDOM(): HTMLElement {
    return createImagePlaceholder(this.source);
  }

  /** Un clic coloca el cursor en el bloque y revela el texto fuente. */
  override ignoreEvent(): boolean {
    return false;
  }
}

/** Crea un elemento `<img>` con fallback automático al marcador si falla la carga. */
export function createImageElement(
  source: ImageSource,
  className = "cm-lp-image",
): HTMLImageElement {
  const image = document.createElement("img");
  image.className = className;
  image.alt = source.alt || t("editor.image.alt");
  image.loading = "lazy";
  image.decoding = "async";
  image.title = source.destination;
  image.addEventListener(
    "error",
    () => {
      image.replaceWith(
        createImagePlaceholder({
          ...source,
          kind: "placeholder",
          src: null,
          reason: source.path ? "invalid-path" : "unsupported",
        }),
      );
    },
    { once: true },
  );
  image.src = source.src ?? "";
  return image;
}

class ImageWidget extends WidgetType {
  constructor(
    private readonly source: ImageSource,
  ) {
    super();
  }

  override eq(other: ImageWidget): boolean {
    return (
      other instanceof ImageWidget &&
      other.source.src === this.source.src &&
      other.source.alt === this.source.alt
    );
  }

  override toDOM(): HTMLElement {
    return createImageElement(this.source, "cm-lp-image");
  }

  /** Un clic coloca el cursor en la imagen y revela el texto fuente. */
  override ignoreEvent(): boolean {
    return false;
  }
}

/** Convierte las imágenes inactivas en decoraciones (imagen o marcador). */
export function buildImageDecorations(state: EditorState): DecorationSet {
  const convert = state.facet(imageSourceConverter);
  const decorations: Range<Decoration>[] = [];

  for (const preview of computeImagePreview(state, [{ from: 0, to: state.doc.length }], convert)) {
    const widget =
      preview.source.kind === "placeholder"
        ? new ImagePlaceholderWidget(preview.source)
        : new ImageWidget(preview.source);
    decorations.push(Decoration.replace({ widget }).range(preview.from, preview.to));
  }

  return Decoration.set(decorations, true);
}

/** Campo de estado con las imágenes previsualizadas. */
export const imagesField = StateField.define<DecorationSet>({
  create: buildImageDecorations,
  update(value, transaction) {
    const documentPathChanged =
      (documentPathOf(transaction.startState) ?? null) !== (documentPathOf(transaction.state) ?? null);
    if (
      transaction.docChanged ||
      transaction.selection ||
      documentPathChanged ||
      syntaxTree(transaction.startState) !== syntaxTree(transaction.state)
    ) {
      return buildImageDecorations(transaction.state);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Extensión de imágenes; permite inyectar el conversor de rutas. */
export function images(options: { convertFileSrc?: FileSourceConverter } = {}): Extension {
  return options.convertFileSrc
    ? [imagesField, imageSourceConverter.of(options.convertFileSrc)]
    : imagesField;
}
