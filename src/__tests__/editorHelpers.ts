import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorState, Extension } from "@codemirror/state";
import type { Decoration, DecorationSet } from "@codemirror/view";
import type { CommandTarget } from "../editor/commands";
import { createEditorState } from "../editor/createEditor";
import { wholeDocument } from "../editor/livePreview/activeRanges";

/** Crea un estado con el árbol de sintaxis ya parseado y el cursor opcional. */
export function stateWithCursor(
  content: string,
  cursor?: number | { anchor: number; head: number },
  extensions?: Extension,
): EditorState {
  const selection =
    typeof cursor === "number" ? { anchor: cursor } : cursor;

  const state = createEditorState({ content, selection, extensions });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state;
}

/** Rangos que cubren todo el documento (en la vista equivaldría a lo visible). */
export const allRanges = wholeDocument;

/** Ejecuta un comando sobre un estado y devuelve si se aplicó y el estado resultante. */
export function runCommand(
  state: EditorState,
  command: (target: CommandTarget) => boolean,
): { applied: boolean; state: EditorState } {
  let result = state;
  const applied = command({
    state,
    dispatch: (transaction) => {
      result = transaction.state;
    },
  });
  return { applied, state: result };
}

/** Convierte rangos en tuplas `[from, to]` para compararlas con `toEqual`. */
export function toTuples(ranges: readonly { from: number; to: number }[]): [number, number][] {
  return ranges.map((range) => [range.from, range.to]);
}

/** Devuelve el estado con el cursor en otra posición (recalcula los campos). */
export function withCursor(state: EditorState, pos: number): EditorState {
  return state.update({ selection: { anchor: pos } }).state;
}

/** Entradas de un `DecorationSet` en todo el documento. */
export function decorationEntries(
  set: DecorationSet,
  docLength: number,
): { from: number; to: number; value: Decoration }[] {
  const entries: { from: number; to: number; value: Decoration }[] = [];
  set.between(0, docLength, (from, to, value) => {
    entries.push({ from, to, value });
  });
  return entries;
}
