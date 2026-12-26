/**
 * Utilidades compartidas del Live Preview para decidir qué sintaxis se oculta.
 *
 * Regla central: una marca solo se oculta cuando ninguna selección (cursor
 * incluido) toca el rango del nodo o la línea a la que pertenece.
 */

import type { EditorState, Line } from "@codemirror/state";

/** Rango de texto [from, to). */
export interface TextRange {
  readonly from: number;
  readonly to: number;
}

/** Rango de sintaxis que se oculta con `Decoration.replace({})`. */
export interface HiddenRange {
  from: number;
  to: number;
}

/**
 * `true` si alguna selección o cursor toca el rango [from, to].
 * Tocar un extremo también cuenta: así el cursor en el borde de un nodo
 * revela su sintaxis para poder editarla.
 */
export function isRangeActive(state: EditorState, from: number, to: number): boolean {
  for (const range of state.selection.ranges) {
    if (range.from <= to && range.to >= from) {
      return true;
    }
  }
  return false;
}

/** `true` si alguna selección o cursor está sobre la línea indicada. */
export function isLineActive(state: EditorState, line: Line): boolean {
  return isRangeActive(state, line.from, line.to);
}

/** Todo el documento como un único rango (útil en pruebas). */
export function wholeDocument(state: EditorState): readonly TextRange[] {
  return [{ from: 0, to: state.doc.length }];
}

/** Espacios o tabuladores que siguen a `pos` sin salir de la línea. */
export function spacesAfter(state: EditorState, pos: number, lineTo: number): number {
  const text = state.sliceDoc(pos, Math.min(lineTo, pos + 8));
  return /^[ \t]*/.exec(text)?.[0].length ?? 0;
}

/** Elimina rangos solapados (los `replace` de CodeMirror no pueden solaparse). */
export function withoutOverlaps(ranges: readonly HiddenRange[]): HiddenRange[] {
  const sorted = ranges
    .filter((range) => range.to > range.from)
    .slice()
    .sort((a, b) => a.from - b.from || a.to - b.to);

  const result: HiddenRange[] = [];
  for (const range of sorted) {
    const previous = result[result.length - 1];
    if (previous && range.from < previous.to) {
      continue;
    }
    result.push(range);
  }
  return result;
}

interface NodeWithParents {
  name: string;
  from: number;
  to: number;
  parent: NodeWithParents | null;
}

/**
 * `true` si el nodo está dentro de una tabla que se está mostrando como widget.
 * En ese caso la tabla entera se sustituye por el widget y no deben aplicarse
 * decoraciones en línea dentro de su rango (los `replace` no pueden solaparse).
 */
export function isInsideRenderedTable(state: EditorState, node: NodeWithParents): boolean {
  let current = node.parent;
  while (current) {
    if (current.name === "Table") {
      return !isRangeActive(state, current.from, current.to);
    }
    current = current.parent;
  }
  return false;
}
