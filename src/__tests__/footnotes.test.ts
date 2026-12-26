import { describe, expect, it } from "vitest";
import {
  buildFootnoteDecorations,
  computeFootnotePreview,
} from "../editor/livePreview/footnotes";
import { allRanges, stateWithCursor, withCursor } from "./editorHelpers";

const DOC = "nota[^1]\n\n[^1]: def **b**\n\nfin";

describe("notas al pie: referencias y definiciones", () => {
  it("sustituye la referencia por un superíndice y limpia la definición", () => {
    const state = stateWithCursor(DOC, DOC.length);
    const preview = computeFootnotePreview(state, allRanges(state));

    expect(preview.widgets).toEqual([
      { from: 4, to: 8, kind: "reference", id: "1" },
      { from: 10, to: 15, kind: "definition-label", id: "1" },
    ]);
    expect(preview.lineClasses).toEqual([{ lineFrom: 10, className: "cm-lp-footnote-def" }]);
  });

  it("revela la referencia que toca el cursor", () => {
    const base = stateWithCursor(DOC, DOC.length);

    expect(computeFootnotePreview(withCursor(base, 4), allRanges(base)).widgets).toEqual([
      { from: 10, to: 15, kind: "definition-label", id: "1" },
    ]);
    expect(computeFootnotePreview(withCursor(base, 8), allRanges(base)).widgets).toEqual([
      { from: 10, to: 15, kind: "definition-label", id: "1" },
    ]);
  });

  it("muestra la etiqueta completa de la definición al editar esa línea", () => {
    const base = stateWithCursor(DOC, DOC.length);
    const preview = computeFootnotePreview(withCursor(base, 12), allRanges(base));

    expect(preview.widgets).toEqual([{ from: 4, to: 8, kind: "reference", id: "1" }]);
    expect(preview.lineClasses).toEqual([{ lineFrom: 10, className: "cm-lp-footnote-def" }]);
  });

  it("admite identificadores largos y varias notas", () => {
    const doc = "a[^uno] b[^nota-larga]\n\n[^uno]: primera\n[^nota-larga]: segunda\n\nfin";
    const state = stateWithCursor(doc, doc.length);
    const preview = computeFootnotePreview(state, allRanges(state));

    expect(preview.widgets.map((widget) => widget.kind + ":" + widget.id)).toEqual([
      "reference:uno",
      "reference:nota-larga",
      "definition-label:uno",
      "definition-label:nota-larga",
    ]);
  });

  it("no decora notas dentro de una tabla renderizada", () => {
    const doc = "| [^1] |\n| --- |\n\nfin";
    const state = stateWithCursor(doc, doc.length);

    expect(computeFootnotePreview(state, allRanges(state))).toEqual({
      widgets: [],
      lineClasses: [],
    });
  });

  it("construye decoraciones con el superíndice", () => {
    const state = stateWithCursor(DOC, DOC.length);
    const set = buildFootnoteDecorations(state, allRanges(state));

    expect(set.size).toBe(3);
    const widgets: HTMLElement[] = [];
    set.between(0, state.doc.length, (_from, _to, value) => {
      const widget = value.spec.widget as { toDOM: () => HTMLElement } | undefined;
      if (widget) {
        widgets.push(widget.toDOM());
      }
    });

    expect(widgets.map((widget) => [widget.className, widget.textContent])).toEqual([
      ["cm-lp-footnote-ref", "1"],
      ["cm-lp-footnote-def-label", "1"],
    ]);
  });
});
