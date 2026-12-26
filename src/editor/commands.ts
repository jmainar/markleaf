/**
 * Acciones de formato Markdown sobre la selección.
 *
 * Todas trabajan sobre el texto real del documento (nunca sobre HTML), por lo
 * que el archivo sigue siendo Markdown puro. Los comandos reciben un
 * `{ state, dispatch }` (la vista de CodeMirror o un objeto equivalente en
 * pruebas) y devuelven `false` cuando no hay nada que hacer.
 */

import { redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  type EditorState,
  type Transaction,
} from "@codemirror/state";
import type { EditorView, KeyBinding } from "@codemirror/view";
import { t } from "../i18n";
import { parseAlignment, parseGfmTable, type ColumnAlignment } from "./livePreview/tables";

export interface CommandTarget {
  state: EditorState;
  dispatch?: (transaction: Transaction) => void;
}

export type EditorCommand = (target: CommandTarget) => boolean;

/** Estado de formato activo en la posición actual del cursor/selección. */
export interface ActiveFormatState {
  headingLevel: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  bold: boolean;
  italic: boolean;
  strikethrough: boolean;
  inlineCode: boolean;
  link: boolean;
  bulletList: boolean;
  orderedList: boolean;
  taskList: boolean;
  blockquote: boolean;
  codeBlock: boolean;
  inTable: boolean;
  tableAlignment: ColumnAlignment | null;
  canUndo: boolean;
  canRedo: boolean;
}

const HEADING_PREFIX_RE = /^(#{1,6})[ \t]+/;
const LINK_RE = /^\[([^\]]*)\]\(([\s\S]*)\)$/;
const TASK_LIST_PREFIX_RE = /^([ \t]*)[-*+][ \t]+\[[ xX]\][ \t]+/;
const BULLET_LIST_PREFIX_RE = /^([ \t]*)[-*+][ \t]+/;
const ORDERED_LIST_PREFIX_RE = /^([ \t]*)\d+\.[ \t]+/;
const BLOCKQUOTE_PREFIX_RE = /^([ \t]*)>[ \t]?/;

function toggleInlineMarker(target: CommandTarget, marker: string): boolean {
  const { state, dispatch } = target;
  if (!dispatch) {
    return false;
  }

  const length = marker.length;
  const result = state.changeByRange((range) => {
    const { from, to } = range;
    const selected = state.sliceDoc(from, to);

    // 1) La selección ya está rodeada por los marcadores: se quitan.
    const before = from >= length ? state.sliceDoc(from - length, from) : "";
    const after = state.sliceDoc(to, to + length);
    if (before === marker && after === marker) {
      return {
        changes: { from: from - length, to: to + length, insert: selected },
        range: EditorSelection.range(from - length, to - length),
      };
    }

    // 2) La selección incluye los marcadores: se quita el contenido interior.
    if (
      selected.length >= length * 2 &&
      selected.startsWith(marker) &&
      selected.endsWith(marker)
    ) {
      const inner = selected.slice(length, selected.length - length);
      return {
        changes: { from, to, insert: inner },
        range: EditorSelection.range(from, from + inner.length),
      };
    }

    // 3) Se envuelve la selección (o se insertan marcadores vacíos).
    return {
      changes: { from, to, insert: marker + selected + marker },
      range: EditorSelection.range(from + length, to + length),
    };
  });

  if (result.changes.empty) {
    return false;
  }

  dispatch(
    state.update({
      changes: result.changes,
      selection: result.selection,
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
}

/** Alterna `**negrita**`. */
export const toggleBold: EditorCommand = (target) => toggleInlineMarker(target, "**");

/** Alterna `*cursiva*`. */
export const toggleItalic: EditorCommand = (target) => toggleInlineMarker(target, "*");

/** Alterna `~~tachado~~`. */
export const toggleStrikethrough: EditorCommand = (target) => toggleInlineMarker(target, "~~");

/** Alterna `` `código` `` en línea. */
export const toggleInlineCode: EditorCommand = (target) => toggleInlineMarker(target, "`");

/**
 * Convierte la selección en un enlace `[texto](url)`, o la devuelve a texto
 * plano si ya era un enlace completo. La URL queda seleccionada para escribir.
 */
export const toggleLink: EditorCommand = (target) => {
  const { state, dispatch } = target;
  if (!dispatch) {
    return false;
  }

  const placeholder = t("editor.linkPlaceholder");
  const result = state.changeByRange((range) => {
    const selected = state.sliceDoc(range.from, range.to);
    const match = LINK_RE.exec(selected);

    if (match) {
      const label = match[1] ?? "";
      return {
        changes: { from: range.from, to: range.to, insert: label },
        range: EditorSelection.range(range.from, range.from + label.length),
      };
    }

    const label = selected;
    const insert = `[${label}](${placeholder})`;
    const urlStart = range.from + 1 + label.length + 2;
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.range(urlStart, urlStart + placeholder.length),
    };
  });

  if (result.changes.empty) {
    return false;
  }

  dispatch(
    state.update({
      changes: result.changes,
      selection: result.selection,
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
};

/**
 * Alterna un encabezado ATX de nivel `level` (1–6) en todas las líneas
 * seleccionadas: lo quita si ya tienen ese nivel, lo cambia si tienen otro y lo
 * añade si no son encabezados.
 */
export function toggleHeading(target: CommandTarget, level: number): boolean {
  const { state, dispatch } = target;
  if (!dispatch || !Number.isInteger(level) || level < 1 || level > 6) {
    return false;
  }

  const lineNumbers = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const lastLine = state.doc.lineAt(range.to);
    // Una selección que termina al inicio de una línea no incluye esa línea.
    const last = range.to > range.from && range.to === lastLine.from ? lastLine.number - 1 : lastLine.number;
    for (let number = first; number <= last; number++) {
      lineNumbers.add(number);
    }
  }

  if (lineNumbers.size === 0) {
    return false;
  }

  const insertedPrefixByLine = new Map<number, number>();
  const specs = [...lineNumbers]
    .sort((a, b) => a - b)
    .map((number) => {
      const line = state.doc.line(number);
      const match = HEADING_PREFIX_RE.exec(line.text);
      if (match && match[1]?.length === level) {
        return { from: line.from, to: line.from + match[0].length, insert: "" };
      }
      const prefix = `${"#".repeat(level)} `;
      insertedPrefixByLine.set(number, prefix.length);
      return {
        from: line.from,
        to: line.from + (match ? match[0].length : 0),
        insert: prefix,
      };
    });

  const changes = state.changes(specs);
  if (changes.empty) {
    return false;
  }

  const mappedSelection = state.selection.map(changes, 1);
  const adjustedRanges = mappedSelection.ranges.map((range, index) => {
    const original = state.selection.ranges[index];
    if (!original || !range.empty) {
      return range;
    }
    const lineNumber = state.doc.lineAt(original.head).number;
    const prefixLength = insertedPrefixByLine.get(lineNumber);
    if (!prefixLength) {
      return range;
    }
    const newLineStart = changes.mapPos(state.doc.line(lineNumber).from, -1);
    const minPos = newLineStart + prefixLength;
    return range.head < minPos ? EditorSelection.cursor(minPos) : range;
  });

  dispatch(
    state.update({
      changes,
      selection: EditorSelection.create(adjustedRanges, mappedSelection.mainIndex),
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
}

function selectedLineNumbers(state: EditorState): number[] {
  const lineNumbers = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const lastLine = state.doc.lineAt(range.to);
    const last =
      range.to > range.from && range.to === lastLine.from
        ? lastLine.number - 1
        : lastLine.number;
    for (let number = first; number <= last; number++) {
      lineNumbers.add(number);
    }
  }
  return [...lineNumbers].sort((a, b) => a - b);
}

/** Quita cualquier prefijo de encabezado ATX (`# `…`###### `) en las líneas seleccionadas. */
export const setParagraph: EditorCommand = (target) => {
  const { state, dispatch } = target;
  if (!dispatch) {
    return false;
  }

  const specs = selectedLineNumbers(state).flatMap((number) => {
    const line = state.doc.line(number);
    const match = HEADING_PREFIX_RE.exec(line.text);
    if (!match) {
      return [];
    }
    return [{ from: line.from, to: line.from + match[0].length, insert: "" }];
  });

  if (specs.length === 0) {
    return false;
  }

  const changes = state.changes(specs);
  dispatch(
    state.update({
      changes,
      selection: state.selection.map(changes, 1),
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
};

type ListKind = "bullet" | "ordered" | "task";

function stripAnyListPrefix(text: string): { indent: string; prefixLength: number; kind: ListKind | null } {
  const task = TASK_LIST_PREFIX_RE.exec(text);
  if (task) {
    return { indent: task[1] ?? "", prefixLength: task[0].length, kind: "task" };
  }
  const bullet = BULLET_LIST_PREFIX_RE.exec(text);
  if (bullet) {
    return { indent: bullet[1] ?? "", prefixLength: bullet[0].length, kind: "bullet" };
  }
  const ordered = ORDERED_LIST_PREFIX_RE.exec(text);
  if (ordered) {
    return { indent: ordered[1] ?? "", prefixLength: ordered[0].length, kind: "ordered" };
  }
  const indentMatch = /^([ \t]*)/.exec(text);
  return { indent: indentMatch?.[1] ?? "", prefixLength: indentMatch?.[0].length ?? 0, kind: null };
}

function toggleListKind(target: CommandTarget, kind: ListKind): boolean {
  const { state, dispatch } = target;
  if (!dispatch) {
    return false;
  }

  const numbers = selectedLineNumbers(state);
  if (numbers.length === 0) {
    return false;
  }

  const lines = numbers.map((number) => state.doc.line(number));
  const allMatch = lines.every((line) => stripAnyListPrefix(line.text).kind === kind);

  const specs = lines.map((line, index) => {
    const info = stripAnyListPrefix(line.text);
    if (allMatch) {
      return {
        from: line.from + info.indent.length,
        to: line.from + info.prefixLength,
        insert: "",
      };
    }
    const prefix =
      kind === "bullet" ? "- " : kind === "task" ? "- [ ] " : `${index + 1}. `;
    return {
      from: line.from + info.indent.length,
      to: line.from + info.prefixLength,
      insert: prefix,
    };
  });

  const changes = state.changes(specs);
  if (changes.empty) {
    return false;
  }

  dispatch(
    state.update({
      changes,
      selection: state.selection.map(changes, 1),
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
}

/** Alterna lista con viñetas (`- `) en las líneas seleccionadas. */
export const toggleBulletList: EditorCommand = (target) => toggleListKind(target, "bullet");

/** Alterna lista numerada (`1. `) en las líneas seleccionadas. */
export const toggleOrderedList: EditorCommand = (target) => toggleListKind(target, "ordered");

/** Alterna lista de tareas (`- [ ] `) en las líneas seleccionadas. */
export const toggleTaskList: EditorCommand = (target) => toggleListKind(target, "task");

/** Alterna cita en bloque (`> `) en las líneas seleccionadas. */
export const toggleBlockquote: EditorCommand = (target) => {
  const { state, dispatch } = target;
  if (!dispatch) {
    return false;
  }

  const numbers = selectedLineNumbers(state);
  if (numbers.length === 0) {
    return false;
  }

  const lines = numbers.map((number) => state.doc.line(number));
  const allQuoted = lines.every((line) => BLOCKQUOTE_PREFIX_RE.test(line.text));

  const specs = lines.map((line) => {
    const match = BLOCKQUOTE_PREFIX_RE.exec(line.text);
    if (allQuoted && match) {
      const indentLen = match[1]?.length ?? 0;
      return {
        from: line.from + indentLen,
        to: line.from + match[0].length,
        insert: "",
      };
    }
    return { from: line.from, to: line.from, insert: "> " };
  });

  const changes = state.changes(specs);
  if (changes.empty) {
    return false;
  }

  dispatch(
    state.update({
      changes,
      selection: state.selection.map(changes, 1),
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
};

/**
 * Inserta o envuelve las líneas seleccionadas en un bloque de código cercado
 * (```` ``` ````). Si el cursor ya está en un bloque cercado, quita las vallas.
 */
export const toggleCodeBlock: EditorCommand = (target) => {
  const { state, dispatch } = target;
  if (!dispatch) {
    return false;
  }

  const main = state.selection.main;
  // Si el cursor está dentro de un FencedCode, quitamos las vallas de apertura y cierre.
  let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(
    state,
  ).resolveInner(main.from, 1);
  while (node && node.name !== "FencedCode") {
    node = node.parent;
  }

  if (node && node.name === "FencedCode") {
    const firstLine = state.doc.lineAt(node.from);
    const lastLine = state.doc.lineAt(node.to);
    if (lastLine.number > firstLine.number && /^([ ]{0,3})(`{3,}|~{3,})/.test(firstLine.text)) {
      const innerFrom = firstLine.to + 1;
      const hasClosingFence = /^([ ]{0,3})(`{3,}|~{3,})[ \t]*$/.test(lastLine.text);
      const innerTo = hasClosingFence ? Math.max(innerFrom, lastLine.from - 1) : lastLine.to;
      const inner = state.sliceDoc(innerFrom, innerTo);
      dispatch(
        state.update({
          changes: { from: firstLine.from, to: lastLine.to, insert: inner },
          selection: EditorSelection.cursor(firstLine.from + inner.length),
          scrollIntoView: true,
          userEvent: "input",
        }),
      );
      return true;
    }
  }

  if (main.empty) {
    const line = state.doc.lineAt(main.from);
    const isLineEmpty = line.text.trim().length === 0;
    const prefix = isLineEmpty ? "" : "\n\n";
    const insert = `${prefix}\`\`\`\n\n\`\`\``;
    const cursorPos = (isLineEmpty ? line.from : line.to) + prefix.length + 4;
    dispatch(
      state.update({
        changes: {
          from: isLineEmpty ? line.from : line.to,
          to: line.to,
          insert,
        },
        selection: EditorSelection.cursor(cursorPos),
        scrollIntoView: true,
        userEvent: "input",
      }),
    );
    return true;
  }

  const firstLine = state.doc.lineAt(main.from);
  const lastLineRaw = state.doc.lineAt(main.to);
  const lastLine =
    main.to > main.from && main.to === lastLineRaw.from
      ? state.doc.line(lastLineRaw.number - 1)
      : lastLineRaw;
  const body = state.sliceDoc(firstLine.from, lastLine.to);
  const insert = `\`\`\`\n${body}\n\`\`\``;

  dispatch(
    state.update({
      changes: { from: firstLine.from, to: lastLine.to, insert },
      selection: EditorSelection.range(firstLine.from + 4, firstLine.from + 4 + body.length),
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
};

/** Inserta un separador horizontal (`---`) rodeado de líneas en blanco para no crear un encabezado Setext. */
export const insertHorizontalRule: EditorCommand = (target) => {
  const { state, dispatch } = target;
  if (!dispatch) {
    return false;
  }

  const pos = state.selection.main.to;
  const line = state.doc.lineAt(pos);
  const prevLine = line.number > 1 ? state.doc.line(line.number - 1) : null;

  let prefix = "";
  let replaceFrom = line.to;
  if (line.text.trim().length === 0) {
    replaceFrom = line.from;
    if (prevLine && prevLine.text.trim().length > 0) {
      prefix = "\n";
    }
  } else {
    prefix = "\n\n";
  }

  const insert = `${prefix}---\n\n`;
  dispatch(
    state.update({
      changes: { from: replaceFrom, to: line.to, insert },
      selection: EditorSelection.cursor(replaceFrom + insert.length),
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
};

/**
 * Inserta una tabla GFM bien formada de `rows` filas totales (1 cabecera +
 * `rows - 1` filas de cuerpo, mínimo 2 filas) y `cols` columnas (1–6), dejando
 * seleccionada la primera cabecera para escribir de inmediato.
 */
export function insertTable(target: CommandTarget, rows: number, cols: number): boolean {
  const { state, dispatch } = target;
  if (!dispatch) {
    return false;
  }

  const safeRows = Math.max(2, Math.min(6, Math.floor(rows)));
  const safeCols = Math.max(1, Math.min(6, Math.floor(cols)));
  const headerWord = t("toolbar.tableHeaderPrefix");

  const headerCells = Array.from({ length: safeCols }, (_, i) => `${headerWord} ${i + 1}`);
  const headerLine = `| ${headerCells.join(" | ")} |`;
  const delimiterLine = `| ${Array.from({ length: safeCols }, () => "---").join(" | ")} |`;
  const bodyLine = `| ${Array.from({ length: safeCols }, () => " ").join(" | ")} |`;
  const bodyLines = Array.from({ length: safeRows - 1 }, () => bodyLine);
  const tableText = [headerLine, delimiterLine, ...bodyLines].join("\n");

  const pos = state.selection.main.to;
  const line = state.doc.lineAt(pos);
  const isLineEmpty = line.text.trim().length === 0;
  const from = isLineEmpty ? line.from : line.to;
  const prefix = isLineEmpty ? "" : "\n\n";
  const suffix = "\n";
  const insert = `${prefix}${tableText}${suffix}`;

  const firstHeaderStart = from + prefix.length + 2;
  const firstHeaderEnd = firstHeaderStart + headerCells[0]!.length;

  dispatch(
    state.update({
      changes: { from, to: line.to, insert },
      selection: EditorSelection.range(firstHeaderStart, firstHeaderEnd),
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
}

/** Inserta la sintaxis Markdown de una imagen `![alt](path)` en la selección actual. */
export function insertImageMarkdown(
  target: CommandTarget,
  relativePath: string,
  fallbackAlt?: string,
): boolean {
  const { state, dispatch } = target;
  if (!dispatch || relativePath.trim().length === 0) {
    return false;
  }

  const { from, to } = state.selection.main;
  const selected = state.sliceDoc(from, to).replace(/[[\]|]/g, "").trim();
  const safeAlt =
    selected ||
    (fallbackAlt ?? "").replace(/[[\]|]/g, "").trim() ||
    t("editor.image.alt");
  const destination = /\s/.test(relativePath) ? `<${relativePath}>` : relativePath;
  const insert = `![${safeAlt}](${destination})`;

  dispatch(
    state.update({
      changes: { from, to, insert },
      selection: EditorSelection.cursor(from + insert.length),
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
}

/** Ejecuta deshacer en la vista de CodeMirror. */
export function runUndo(view: EditorView): boolean {
  return undo(view);
}

/** Ejecuta rehacer en la vista de CodeMirror. */
export function runRedo(view: EditorView): boolean {
  return redo(view);
}

interface TableColumnContext {
  delimiterLineFrom: number;
  delimiterLineTo: number;
  delimiterLineText: string;
  columnIndex: number;
  columnCount: number;
  alignment: ColumnAlignment;
}

function columnIndexAtOffset(
  lineText: string,
  offsetInLine: number,
  columnCount: number,
): number {
  const leadingSpaces = lineText.length - lineText.trimStart().length;
  const hasLeadingPipe = lineText[leadingSpaces] === "|";
  const scanStart = hasLeadingPipe ? leadingSpaces + 1 : leadingSpaces;
  const clampedOffset = Math.max(0, Math.min(offsetInLine, lineText.length));

  let column = 0;
  for (let i = scanStart; i < clampedOffset; i++) {
    const ch = lineText[i];
    if (ch === "\\" && lineText[i + 1] === "|") {
      i += 1;
      continue;
    }
    if (ch === "|") {
      column += 1;
    }
  }

  return Math.max(0, Math.min(column, columnCount - 1));
}

function findTableColumnContext(state: EditorState, pos: number): TableColumnContext | null {
  const tree = syntaxTree(state);
  const findTableNode = (side: -1 | 1) => {
    let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, side);
    while (node && node.name !== "Table") {
      node = node.parent;
    }
    return node;
  };

  const tableNode = findTableNode(-1) ?? findTableNode(1);
  if (!tableNode) {
    return null;
  }

  const table = parseGfmTable(state.sliceDoc(tableNode.from, tableNode.to));
  if (!table || table.columnCount === 0) {
    return null;
  }

  const firstLine = state.doc.lineAt(tableNode.from);
  if (firstLine.number + 1 > state.doc.lines) {
    return null;
  }
  const delimiterLine = state.doc.line(firstLine.number + 1);
  if (delimiterLine.from > tableNode.to) {
    return null;
  }

  const currentLine = state.doc.lineAt(pos);
  const columnIndex = columnIndexAtOffset(
    currentLine.text,
    pos - currentLine.from,
    table.columnCount,
  );
  const alignment = table.alignments[columnIndex] ?? "none";

  return {
    delimiterLineFrom: delimiterLine.from,
    delimiterLineTo: delimiterLine.to,
    delimiterLineText: delimiterLine.text,
    columnIndex,
    columnCount: table.columnCount,
    alignment,
  };
}

function formatDelimiterCell(alignment: ColumnAlignment): string {
  switch (alignment) {
    case "left":
      return ":---";
    case "center":
      return ":---:";
    case "right":
      return "---:";
    case "none":
    default:
      return "---";
  }
}

function rewriteDelimiterColumn(
  delimiterLineText: string,
  columnIndex: number,
  nextAlignment: ColumnAlignment,
): string | null {
  const leadingSpacesMatch = /^[ \t]*/.exec(delimiterLineText);
  const leadingSpaces = leadingSpacesMatch?.[0] ?? "";
  const trimmed = delimiterLineText.trim();
  const hasLeadingPipe = trimmed.startsWith("|");
  const hasTrailingPipe = trimmed.endsWith("|");

  let inner = trimmed;
  if (hasLeadingPipe) {
    inner = inner.slice(1);
  }
  if (hasTrailingPipe) {
    inner = inner.slice(0, -1);
  }

  const rawCells = inner.split("|");
  if (columnIndex < 0 || columnIndex >= rawCells.length) {
    return null;
  }

  const targetCell = rawCells[columnIndex] ?? "";
  if (parseAlignment(targetCell) === null) {
    return null;
  }

  const formatted = formatDelimiterCell(nextAlignment);
  rawCells[columnIndex] = ` ${formatted} `;

  const joined = rawCells.join("|");
  const prefix = hasLeadingPipe ? "|" : "";
  const suffix = hasTrailingPipe ? "|" : "";
  return `${leadingSpaces}${prefix}${joined}${suffix}`;
}

/**
 * Aplica (o alterna a sin alineación si ya está activa) la alineación GFM
 * (`:---`, `:---:`, `---:`) a la columna actual de la tabla donde está el cursor.
 * Devuelve `false` si el cursor no está dentro de una tabla GFM válida.
 */
export function setTableColumnAlignment(
  target: CommandTarget,
  alignment: Exclude<ColumnAlignment, "none">,
): boolean {
  const { state, dispatch } = target;
  if (!dispatch) {
    return false;
  }

  const context = findTableColumnContext(state, state.selection.main.head);
  if (!context) {
    return false;
  }

  const nextAlignment: ColumnAlignment =
    context.alignment === alignment ? "none" : alignment;
  const rewritten = rewriteDelimiterColumn(
    context.delimiterLineText,
    context.columnIndex,
    nextAlignment,
  );
  if (rewritten === null || rewritten === context.delimiterLineText) {
    return false;
  }

  const changes = state.changes({
    from: context.delimiterLineFrom,
    to: context.delimiterLineTo,
    insert: rewritten,
  });

  dispatch(
    state.update({
      changes,
      selection: state.selection.map(changes, 1),
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
}

/** Calcula qué estilos y bloques están activos en la posición actual del cursor. */
export function getActiveFormatState(state: EditorState): ActiveFormatState {
  const main = state.selection.main;
  const line = state.doc.lineAt(main.head);
  const lineText = line.text;

  const headingMatch = HEADING_PREFIX_RE.exec(lineText);
  const headingLevel = (headingMatch ? headingMatch[1]!.length : 0) as ActiveFormatState["headingLevel"];
  const listInfo = stripAnyListPrefix(lineText);
  const blockquote = BLOCKQUOTE_PREFIX_RE.test(lineText);

  let bold = false;
  let italic = false;
  let strikethrough = false;
  let inlineCode = false;
  let link = false;
  let codeBlock = false;

  const tree = syntaxTree(state);
  const inspectPos = (pos: number) => {
    let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, -1);
    while (node) {
      switch (node.name) {
        case "StrongEmphasis":
          bold = true;
          break;
        case "Emphasis":
          italic = true;
          break;
        case "Strikethrough":
          strikethrough = true;
          break;
        case "InlineCode":
          inlineCode = true;
          break;
        case "Link":
        case "URL":
          link = true;
          break;
        case "FencedCode":
        case "CodeBlock":
          codeBlock = true;
          break;
        default:
          break;
      }
      node = node.parent;
    }
  };

  inspectPos(main.head);
  if (main.head > main.from) {
    inspectPos(main.from);
  } else if (main.head < state.doc.length) {
    // Cuando el cursor está justo al inicio de una marca, inspeccionamos también hacia delante.
    const nextNode = tree.resolveInner(main.head, 1);
    if (nextNode.from === main.head) {
      let current: ReturnType<typeof tree.resolveInner> | null = nextNode;
      while (current) {
        if (current.name === "FencedCode" || current.name === "CodeBlock") {
          codeBlock = true;
          break;
        }
        current = current.parent;
      }
    }
  }

  const tableContext = findTableColumnContext(state, main.head);

  return {
    headingLevel,
    bold,
    italic,
    strikethrough,
    inlineCode,
    link,
    bulletList: listInfo.kind === "bullet",
    orderedList: listInfo.kind === "ordered",
    taskList: listInfo.kind === "task",
    blockquote,
    codeBlock,
    inTable: tableContext !== null,
    tableAlignment: tableContext?.alignment ?? null,
    canUndo: undoDepth(state) > 0,
    canRedo: redoDepth(state) > 0,
  };
}

/** Adapta una vista de CodeMirror al formato que esperan los comandos. */
function targetOf(view: EditorView): CommandTarget {
  return { state: view.state, dispatch: (transaction) => view.dispatch(transaction) };
}

/** Atajos de formato (`Mod` = Ctrl en Windows/Linux, Cmd en macOS). */
export const formattingKeymap: readonly KeyBinding[] = [
  { key: "Mod-b", run: (view) => toggleBold(targetOf(view)) },
  { key: "Mod-i", run: (view) => toggleItalic(targetOf(view)) },
  { key: "Mod-Shift-x", run: (view) => toggleStrikethrough(targetOf(view)) },
  { key: "Mod-e", run: (view) => toggleInlineCode(targetOf(view)) },
  { key: "Mod-k", run: (view) => toggleLink(targetOf(view)) },
  ...[1, 2, 3, 4, 5, 6].map((level) => ({
    key: `Mod-Alt-${level}`,
    run: (view: EditorView) => toggleHeading(targetOf(view), level),
  })),
];
