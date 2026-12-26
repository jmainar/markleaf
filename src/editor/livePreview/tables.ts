/**
 * Tablas GFM renderizadas como widget de bloque.
 *
 * En CodeMirror 6 las decoraciones `replace` que abarcan varios saltos de línea
 * deben provenir de un `StateField`, así que aquí se usa `tablesField` (no un
 * `ViewPlugin`). Mientras ninguna selección toque el rango de la tabla, el
 * bloque completo se sustituye por una tabla HTML con alineaciones y formato
 * en línea básico. Al hacer clic en la tabla o entrar con el teclado, la
 * selección toca el rango y se revela el texto fuente GFM para editarlo.
 */

import { syntaxTree } from "@codemirror/language";
import { StateField, type EditorState, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { openUrl } from "@tauri-apps/plugin-opener";
import { t } from "../../i18n";
import { documentPathOf } from "../documentInfo";
import { isRangeActive } from "./activeRanges";
import {
  createImageElement,
  createImagePlaceholder,
  imageSourceConverter,
  resolveImageSource,
  type FileSourceConverter,
} from "./images";
import { toOpenableUrl } from "./inlineMarks";

export type ColumnAlignment = "left" | "center" | "right" | "none";

export interface GfmTable {
  /** Líneas de texto fuente de la tabla (sin saltos). */
  lines: string[];
  /** Celdas ya recortadas; la primera fila es la cabecera. */
  rows: string[][];
  alignments: ColumnAlignment[];
  columnCount: number;
}

/** Tabla que se mostrará como widget (rango y texto fuente). */
export interface TablePreview {
  from: number;
  to: number;
  table: GfmTable;
  /** Posición de inicio de cada fila en el documento (para llevar el cursor). */
  rowStarts: number[];
}

function hasUnescapedTrailingPipe(text: string): boolean {
  if (!text.endsWith("|")) {
    return false;
  }
  let backslashes = 0;
  for (let index = text.length - 2; index >= 0 && text[index] === "\\"; index--) {
    backslashes += 1;
  }
  return backslashes % 2 === 0;
}

/**
 * Divide una fila en celdas: admite pipes iniciales/finales opcionales y
 * pipes escapados (`\|`), que se convierten en `|` literal.
 */
export function splitTableRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith("|")) {
    text = text.slice(1);
  }
  if (hasUnescapedTrailingPipe(text)) {
    text = text.slice(0, -1);
  }

  const cells: string[] = [];
  let current = "";

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === "\\" && text[index + 1] === "|") {
      current += "|";
      index += 1;
    } else if (char === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

/** Interpreta una celda delimitadora (`:---`, `:---:`, `---:`, `---`). */
export function parseAlignment(cell: string): ColumnAlignment | null {
  const match = /^(:?)-+(:?)$/.exec(cell.trim());
  if (!match) {
    return null;
  }
  const start = match[1] === ":";
  const end = match[2] === ":";
  if (start && end) {
    return "center";
  }
  if (start) {
    return "left";
  }
  if (end) {
    return "right";
  }
  return "none";
}

/**
 * Parsea el texto fuente de una tabla GFM. Devuelve `null` si la segunda línea
 * no es una fila delimitadora válida o no coincide en número de columnas.
 */
export function parseGfmTable(text: string): GfmTable | null {
  const lines = text.split(/\r?\n/);
  if (lines.length < 2) {
    return null;
  }

  const header = splitTableRow(lines[0] ?? "");
  const delimiter = splitTableRow(lines[1] ?? "");
  if (header.length === 0 || header.length !== delimiter.length) {
    return null;
  }

  const alignments: ColumnAlignment[] = [];
  for (const cell of delimiter) {
    const alignment = parseAlignment(cell);
    if (!alignment) {
      return null;
    }
    alignments.push(alignment);
  }

  const columnCount = header.length;
  const rows = lines.slice(2).map((line) => {
    const cells = splitTableRow(line).slice(0, columnCount);
    while (cells.length < columnCount) {
      cells.push("");
    }
    return cells;
  });

  return { lines, rows: [header, ...rows], alignments, columnCount };
}

/** Tablas que deben mostrarse como widget (sin selección en su rango). */
export function computeTablePreview(state: EditorState): TablePreview[] {
  const tables: TablePreview[] = [];
  const visited = new Set<string>();
  const tree = syntaxTree(state);

  tree.iterate({
    enter(node) {
      if (node.name !== "Table") {
        return;
      }
      const key = `${node.from}:${node.to}`;
      if (visited.has(key)) {
        return;
      }
      visited.add(key);

      // El `replace` de bloque debe cubrir líneas completas.
      if (state.doc.lineAt(node.from).from !== node.from || state.doc.lineAt(node.to).to !== node.to) {
        return;
      }
      if (isRangeActive(state, node.from, node.to)) {
        return;
      }

      const table = parseGfmTable(state.sliceDoc(node.from, node.to));
      if (!table) {
        return;
      }

      const rowStarts: number[] = [];
      let offset = node.from;
      for (const line of table.lines) {
        rowStarts.push(offset);
        offset += line.length + 1;
      }

      tables.push({ from: node.from, to: node.to, table, rowStarts });
    },
  });

  return tables;
}

type InlineNode =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong"; children: InlineNode[] }
  | { type: "em"; children: InlineNode[] }
  | { type: "del"; children: InlineNode[] }
  | { type: "link"; href: string; children: InlineNode[] }
  | { type: "image"; alt: string; destination: string };

/** Contexto opcional para resolver imágenes locales dentro de celdas de tabla. */
export interface InlineRenderContext {
  documentPath: string | null;
  convertFileSrc: FileSourceConverter;
}

const IMAGE_INLINE_RE = /^!\[([^\]]*)\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/;
const LINK_RE = /^\[([^\]]*)\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/;
const AUTOLINK_RE = /^<((?:https?:\/\/)[^>\s]+)>/;
const URL_RE = /^https?:\/\/[^\s<>()]+/;
const CODE_RE = /^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/;

function findClosing(text: string, marker: string): number {
  let index = text.indexOf(marker, marker.length);
  while (index > 0) {
    const isEscaped = text[index - 1] === "\\";
    const isLongerRun = marker.length === 1 && text[index + 1] === marker;
    if (!isEscaped && !isLongerRun) {
      return index;
    }
    index = text.indexOf(marker, index + 1);
  }
  return -1;
}

/** Parsea formato inline básico (negrita, cursiva, tachado, código y enlaces). */
export function parseInlineMarkdown(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer.length > 0) {
      nodes.push({ type: "text", text: buffer });
      buffer = "";
    }
  };

  let index = 0;
  while (index < text.length) {
    const rest = text.slice(index);

    const image = IMAGE_INLINE_RE.exec(rest);
    if (image) {
      flush();
      nodes.push({
        type: "image",
        alt: image[1] ?? "",
        destination: (image[2] ?? "").replace(/^<|>$/g, ""),
      });
      index += image[0].length;
      continue;
    }

    if (rest.startsWith("![")) {
      buffer += "![";
      index += 2;
      continue;
    }

    const code = CODE_RE.exec(rest);
    if (code) {
      flush();
      nodes.push({ type: "code", text: code[2] ?? "" });
      index += code[0].length;
      continue;
    }

    const link = LINK_RE.exec(rest);
    if (link) {
      flush();
      nodes.push({
        type: "link",
        href: (link[2] ?? "").replace(/^<|>$/g, ""),
        children: parseInlineMarkdown(link[1] ?? ""),
      });
      index += link[0].length;
      continue;
    }

    const autolink = AUTOLINK_RE.exec(rest);
    if (autolink) {
      flush();
      nodes.push({
        type: "link",
        href: autolink[1] ?? "",
        children: [{ type: "text", text: autolink[1] ?? "" }],
      });
      index += autolink[0].length;
      continue;
    }

    const url = URL_RE.exec(rest);
    if (url) {
      flush();
      nodes.push({ type: "link", href: url[0], children: [{ type: "text", text: url[0] }] });
      index += url[0].length;
      continue;
    }

    if (rest.startsWith("**")) {
      const end = findClosing(rest, "**");
      if (end > 0) {
        flush();
        nodes.push({ type: "strong", children: parseInlineMarkdown(rest.slice(2, end)) });
        index += end + 2;
        continue;
      }
    }

    if (rest.startsWith("~~")) {
      const end = findClosing(rest, "~~");
      if (end > 0) {
        flush();
        nodes.push({ type: "del", children: parseInlineMarkdown(rest.slice(2, end)) });
        index += end + 2;
        continue;
      }
    }

    const marker = rest[0];
    if (marker === "*" || marker === "_") {
      const end = findClosing(rest, marker);
      const inner = rest.slice(1, end);
      if (end > 0 && inner.length > 0 && !/^\s/.test(inner) && !/\s$/.test(inner)) {
        flush();
        nodes.push({ type: "em", children: parseInlineMarkdown(inner) });
        index += end + 1;
        continue;
      }
    }

    buffer += marker ?? "";
    index += 1;
  }

  flush();
  return nodes;
}

/** Renderiza nodos inline en DOM (sin `innerHTML`, para evitar inyecciones). */
export function renderInlineMarkdown(
  parent: HTMLElement,
  nodes: InlineNode[],
  context?: InlineRenderContext,
): void {
  for (const node of nodes) {
    switch (node.type) {
      case "text":
        parent.append(document.createTextNode(node.text));
        break;
      case "code": {
        const code = document.createElement("code");
        code.textContent = node.text;
        parent.append(code);
        break;
      }
      case "strong":
      case "em":
      case "del": {
        const element = document.createElement(
          node.type === "strong" ? "strong" : node.type === "em" ? "em" : "del",
        );
        renderInlineMarkdown(element, node.children, context);
        parent.append(element);
        break;
      }
      case "link": {
        const url = toOpenableUrl(node.href);
        const element = document.createElement(url ? "a" : "span");
        if (url) {
          element.setAttribute("href", url);
          element.setAttribute("title", url);
        } else {
          element.className = "cm-lp-link";
        }
        renderInlineMarkdown(element, node.children, context);
        parent.append(element);
        break;
      }
      case "image": {
        const convert = context?.convertFileSrc ?? (() => null);
        const resolved = resolveImageSource(
          context?.documentPath ?? null,
          node.destination,
          convert,
        );
        const source = { ...resolved, alt: node.alt };
        if (source.kind === "placeholder") {
          parent.append(createImagePlaceholder(source));
        } else {
          parent.append(createImageElement(source, "cm-lp-table-image"));
        }
        break;
      }
    }
  }
}

class TableWidget extends WidgetType {
  constructor(
    private readonly preview: TablePreview,
    private readonly source: string,
    private readonly documentPath: string | null,
    private readonly convertFileSrc: FileSourceConverter,
  ) {
    super();
  }

  override eq(other: TableWidget): boolean {
    return (
      other instanceof TableWidget &&
      other.source === this.source &&
      other.documentPath === this.documentPath
    );
  }

  override toDOM(): HTMLElement {
    const { table } = this.preview;
    const wrapper = document.createElement("div");
    wrapper.className = "cm-lp-table-wrap";

    const element = document.createElement("table");
    element.className = "cm-lp-table";
    element.setAttribute("aria-label", t("editor.table"));

    const header = document.createElement("thead");
    const headerRow = document.createElement("tr");
    this.fillRow(headerRow, table.rows[0] ?? [], table.alignments, "th");
    header.append(headerRow);

    const body = document.createElement("tbody");
    for (const cells of table.rows.slice(1)) {
      const row = document.createElement("tr");
      this.fillRow(row, cells, table.alignments, "td");
      body.append(row);
    }

    element.append(header, body);
    wrapper.append(element);

    // Los enlaces dentro de las celdas se abren con el sistema.
    wrapper.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      const anchor = target.closest("a");
      const url = anchor ? toOpenableUrl(anchor.getAttribute("href") ?? "") : null;
      if (url) {
        event.preventDefault();
        void openUrl(url).catch((error: unknown) => {
          console.error("No se pudo abrir el enlace:", error);
        });
      }
    });

    return wrapper;
  }

  private fillRow(
    row: HTMLElement,
    cells: readonly string[],
    alignments: readonly ColumnAlignment[],
    tag: "th" | "td",
  ): void {
    for (let column = 0; column < cells.length; column++) {
      const cell = document.createElement(tag);
      const alignment = alignments[column] ?? "none";
      if (alignment !== "none") {
        cell.style.textAlign = alignment;
      }
      renderInlineMarkdown(cell, parseInlineMarkdown(cells[column] ?? ""), {
        documentPath: this.documentPath,
        convertFileSrc: this.convertFileSrc,
      });
      row.append(cell);
    }
  }

  /**
   * El editor gestiona los clics (coloque el cursor en el bloque y revela el
   * texto fuente); solo los enlaces se ignoran para abrirlos desde el widget.
   */
  override ignoreEvent(event: Event): boolean {
    return event.target instanceof Element && event.target.closest("a") !== null;
  }
}

/** Convierte las tablas inactivas en decoraciones de bloque. */
export function buildTableDecorations(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const documentPath = documentPathOf(state);
  const convertFileSrc = state.facet(imageSourceConverter);

  for (const preview of computeTablePreview(state)) {
    decorations.push(
      Decoration.replace({
        widget: new TableWidget(
          preview,
          state.sliceDoc(preview.from, preview.to),
          documentPath,
          convertFileSrc,
        ),
        block: true,
      }).range(preview.from, preview.to),
    );
  }

  return Decoration.set(decorations, true);
}

/** Campo de estado con las tablas renderizadas. */
export const tablesField = StateField.define<DecorationSet>({
  create(state) {
    return buildTableDecorations(state);
  },
  update(value, transaction) {
    const documentPathChanged =
      (documentPathOf(transaction.startState) ?? null) !==
      (documentPathOf(transaction.state) ?? null);
    if (
      transaction.docChanged ||
      transaction.selection ||
      documentPathChanged ||
      syntaxTree(transaction.startState) !== syntaxTree(transaction.state)
    ) {
      return buildTableDecorations(transaction.state);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});
