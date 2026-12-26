/**
 * Información del documento abierto que necesita el editor.
 *
 * La ruta del archivo `.md` permite resolver imágenes relativas y saber dónde
 * guardar las imágenes pegadas. Se guarda en un `StateField` para que las
 * decoraciones (imágenes) se recalculen cuando cambia.
 */

import { StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";

/** Efecto para fijar o limpiar la ruta del documento activo. */
export const setDocumentPathEffect = StateEffect.define<string | null>();

/** Ruta absoluta del documento activo, o `null` si aún no se ha guardado. */
export const documentPathField = StateField.define<string | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setDocumentPathEffect)) {
        return effect.value;
      }
    }
    return value;
  },
});

/** Extensión que fija la ruta inicial del documento. */
export function documentPathInit(path: string | null): Extension {
  return documentPathField.init(() => path);
}

/** Ruta del documento activo (o `null`). */
export function documentPathOf(state: EditorState): string | null {
  return state.field(documentPathField, false) ?? null;
}
