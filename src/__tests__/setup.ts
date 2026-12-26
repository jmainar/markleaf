/**
 * Ajustes de entorno para las pruebas en jsdom.
 *
 * jsdom no implementa `Range.getClientRects`, que CodeMirror usa al medir la
 * vista (`drawSelection`). Se añade un stub vacío para evitar errores en las
 * pruebas que montan un `EditorView` real.
 */

type RangeWithRects = {
  getClientRects?: () => DOMRectList;
  getBoundingClientRect?: () => DOMRect;
};

const emptyRectList = (): DOMRectList =>
  ({
    length: 0,
    item: () => null,
    [Symbol.iterator]: function* () {
      // Sin rectángulos.
    },
  }) as unknown as DOMRectList;

if (typeof Range !== "undefined") {
  const range = Range.prototype as unknown as RangeWithRects;
  if (typeof range.getClientRects !== "function") {
    range.getClientRects = emptyRectList;
  }
}
