/**
 * Coordinador de extensiones del modo Live Preview.
 *
 * `livePreview()` devuelve todo lo que se desactiva al conmutar al modo de
 * código fuente plano (`Mod-/`): marcas en línea, bloques, notas al pie,
 * tablas GFM (widget de bloque), imágenes y el manejador de enlaces.
 */

import type { Extension } from "@codemirror/state";
import { blockPreview } from "./blocks";
import { footnotes } from "./footnotes";
import { images, type FileSourceConverter } from "./images";
import { inlineMarks, linkClickHandler } from "./inlineMarks";
import { tablesField } from "./tables";

export interface LivePreviewOptions {
  /** Conversor de rutas absolutas a URLs del protocolo de archivos de Tauri. */
  convertFileSrc?: FileSourceConverter;
}

/** Extensiones activas en modo Live Preview. */
export function livePreview(options: LivePreviewOptions = {}): Extension {
  return [
    inlineMarks(),
    blockPreview(),
    footnotes(),
    tablesField,
    images(options),
    linkClickHandler(),
  ];
}

export { isLineActive, isRangeActive, wholeDocument } from "./activeRanges";
export type { HiddenRange, TextRange } from "./activeRanges";
export { computeBlockPreview, toggleTaskMarker } from "./blocks";
export type { BlockPreview, BlockWidget, LineClass } from "./blocks";
export { computeFootnotePreview } from "./footnotes";
export type { FootnotePreview, FootnoteWidget } from "./footnotes";
export {
  computeImagePreview,
  imageSourceConverter,
  imagesField,
  parseImageSyntax,
  resolveImageSource,
} from "./images";
export type {
  FileSourceConverter,
  ImageKind,
  ImagePlaceholderReason,
  ImagePreview,
  ImageSource,
} from "./images";
export { computeInlinePreview, findLinkAt, toOpenableUrl } from "./inlineMarks";
export type { InlinePreview, ResolvedLink, StyledRange } from "./inlineMarks";
export { extractImageFiles, imageMarkdown, imagePasteHandler, pasteImageFiles } from "./pasteImage";
export type { ImageFile, ImagePasteDeps } from "./pasteImage";
export {
  parseAlignment,
  parseGfmTable,
  parseInlineMarkdown,
  splitTableRow,
  tablesField,
} from "./tables";
export type { ColumnAlignment, GfmTable, TablePreview } from "./tables";
