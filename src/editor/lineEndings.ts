/**
 * Fidelidad de saltos de línea.
 *
 * CodeMirror 6 trabaja siempre con `\n` como separador interno. Para no
 * alterar el archivo original (LF, CRLF, CR o mezclas), markleaf:
 *
 * 1. Abre el documento con `Text.of(lines)` (líneas sin `\r`).
 * 2. Guarda en un `StateField` el separador exacto que seguía a cada línea.
 * 3. Al serializar, vuelve a unir las líneas con esos separadores.
 *
 * Así el texto que no edita el usuario se conserva byte a byte y los saltos
 * nuevos heredan el estilo de la línea en la que se crean.
 */

import {
  StateField,
  Text,
  type EditorState,
  type Extension,
  type Transaction,
} from "@codemirror/state";

export interface LineEndingState {
  /** Separador que sigue a cada línea (índice 0 = primera línea). */
  breaks: string[];
  /** Separador usado cuando no hay ninguno del que heredar. */
  defaultBreak: string;
}

const LINE_BREAK_RE = /\r\n|\n|\r/g;

/** Divide un texto en líneas con cualquier convención de salto. */
export function splitTextLines(text: string): string[] {
  return text.split(LINE_BREAK_RE);
}

/** Normaliza cualquier salto de línea a `\n` (para textos que se insertan). */
export function normalizeLineBreaks(text: string): string {
  return text.replace(LINE_BREAK_RE, "\n");
}

/** Detecta los separadores de un texto y el estilo predominante. */
export function detectLineEndings(text: string): LineEndingState {
  const breaks = text.match(LINE_BREAK_RE) ?? [];
  const crlf = breaks.filter((lineBreak) => lineBreak === "\r\n").length;
  return {
    breaks,
    defaultBreak: crlf * 2 > breaks.length ? "\r\n" : "\n",
  };
}

/** Crea el `Text` de CodeMirror a partir de un texto con cualquier salto. */
export function createDocumentText(text: string): Text {
  return Text.of(splitTextLines(text));
}

function updateBreaks(value: LineEndingState, tr: Transaction): LineEndingState {
  if (!tr.docChanged) {
    return value;
  }

  const doc = tr.startState.doc;
  const edits: { startLine: number; removed: number; inserted: number }[] = [];

  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const startLine = doc.lineAt(fromA).number - 1;
    const endLine = doc.lineAt(toA).number - 1;
    edits.push({ startLine, removed: endLine - startLine, inserted: inserted.lines - 1 });
  });

  if (edits.length === 0) {
    return value;
  }

  const breaks = value.breaks.slice();

  // De atrás hacia delante: los cambios anteriores no desplazan los índices.
  for (let index = edits.length - 1; index >= 0; index--) {
    const edit = edits[index];
    if (!edit) {
      continue;
    }
    const inherited =
      breaks[edit.startLine] ?? breaks[edit.startLine - 1] ?? value.defaultBreak;
    const newBreaks = new Array<string>(edit.inserted).fill(inherited);
    breaks.splice(edit.startLine, edit.removed, ...newBreaks);
  }

  return { breaks, defaultBreak: value.defaultBreak };
}

/** Estado de saltos de línea asociado al documento. */
export const lineEndingsField = StateField.define<LineEndingState>({
  create(state) {
    const breaks = new Array<string>(Math.max(0, state.doc.lines - 1)).fill("\n");
    return { breaks, defaultBreak: "\n" };
  },
  update(value, tr) {
    return updateBreaks(value, tr);
  },
});

/** Extensión que inicializa el campo con los saltos de línea del texto original. */
export function lineEndingsFor(content: string): Extension {
  return lineEndingsField.init(() => detectLineEndings(content));
}

/**
 * Devuelve el documento completo con sus saltos de línea originales.
 * Si el estado no incluye el campo, cae al texto interno (`\n`).
 */
export function documentText(state: EditorState): string {
  const lineEndings = state.field(lineEndingsField, false);
  if (!lineEndings) {
    return state.doc.toString();
  }

  const { breaks, defaultBreak } = lineEndings;
  const doc = state.doc;
  const parts: string[] = [];

  for (let number = 1; number <= doc.lines; number++) {
    if (number > 1) {
      parts.push(breaks[number - 2] ?? defaultBreak);
    }
    parts.push(doc.line(number).text);
  }

  return parts.join("");
}
