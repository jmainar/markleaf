/**
 * Acciones de formato Markdown sobre la selección.
 *
 * Todas trabajan sobre el texto real del documento (nunca sobre HTML), por lo
 * que el archivo sigue siendo Markdown puro. Los comandos reciben un
 * `{ state, dispatch }` (la vista de CodeMirror o un objeto equivalente en
 * pruebas) y devuelven `false` cuando no hay nada que hacer.
 */

import {
  EditorSelection,
  type EditorState,
  type Transaction,
} from "@codemirror/state";
import type { EditorView, KeyBinding } from "@codemirror/view";
import { t } from "../i18n";

export interface CommandTarget {
  state: EditorState;
  dispatch?: (transaction: Transaction) => void;
}

export type EditorCommand = (target: CommandTarget) => boolean;

const HEADING_PREFIX_RE = /^(#{1,6})[ \t]+/;
const LINK_RE = /^\[([^\]]*)\]\(([\s\S]*)\)$/;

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

  const specs = [...lineNumbers]
    .sort((a, b) => a - b)
    .map((number) => {
      const line = state.doc.line(number);
      const match = HEADING_PREFIX_RE.exec(line.text);
      if (match && match[1]?.length === level) {
        return { from: line.from, to: line.from + match[0].length, insert: "" };
      }
      return {
        from: line.from,
        to: line.from + (match ? match[0].length : 0),
        insert: `${"#".repeat(level)} `,
      };
    });

  const changes = state.changes(specs);
  if (changes.empty) {
    return false;
  }

  dispatch(
    state.update({
      changes,
      selection: state.selection.map(changes),
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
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
