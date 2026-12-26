import { describe, expect, it } from "vitest";
import { createEditorState } from "../editor/createEditor";
import {
  createDocumentText,
  detectLineEndings,
  documentText,
  normalizeLineBreaks,
  splitTextLines,
} from "../editor/lineEndings";

const stateOf = (content: string) => createEditorState({ content });

const textAfter = (
  content: string,
  changes: { from: number; to?: number; insert?: string },
): string => documentText(stateOf(content).update({ changes }).state);

describe("fidelidad de saltos de línea", () => {
  it.each([
    ["LF", "uno\ndos\ntres\n"],
    ["CRLF", "uno\r\ndos\r\ntres\r\n"],
    ["CR", "uno\rdos\rtres\r"],
    ["mezcla", "uno\r\ndos\ntres\rcuatro"],
    ["sin salto final", "uno\ndos"],
    ["con BOM", "\uFEFF# Título\r\n\r\ntexto 🍃"],
    ["vacío", ""],
  ])("devuelve el texto original tal cual (%s)", (_name, content) => {
    const state = stateOf(content);

    expect(documentText(state)).toBe(content);
    expect(state.doc.toString()).not.toContain("\r");
  });

  it("divide y normaliza cualquier convención de salto", () => {
    expect(splitTextLines("a\r\nb\nc\rd")).toEqual(["a", "b", "c", "d"]);
    expect(normalizeLineBreaks("a\r\nb\rc")).toBe("a\nb\nc");
    expect(createDocumentText("a\r\nb").toString()).toBe("a\nb");
  });

  it("detecta el estilo predominante", () => {
    expect(detectLineEndings("a\nb\nc").defaultBreak).toBe("\n");
    expect(detectLineEndings("a\r\nb\r\nc").defaultBreak).toBe("\r\n");
    expect(detectLineEndings("a\r\nb\r\nc\nd").defaultBreak).toBe("\r\n");
    expect(detectLineEndings("a\r\nb\nc\nd").defaultBreak).toBe("\n");
    expect(detectLineEndings("sin saltos").breaks).toEqual([]);
  });

  it("conserva los saltos al editar una línea", () => {
    expect(textAfter("uno\r\ndos\r\ntres", { from: 3, insert: "X" })).toBe(
      "unoX\r\ndos\r\ntres",
    );
  });

  it("hace que los saltos nuevos hereden el estilo de la línea", () => {
    expect(textAfter("uno\r\ndos", { from: 3, insert: "\n" })).toBe("uno\r\n\r\ndos");
    expect(textAfter("uno\ndos", { from: 3, insert: "\n" })).toBe("uno\n\ndos");
  });

  it("normaliza el texto pegado con saltos CRLF", () => {
    const inserted = "a\r\nb";
    const result = textAfter("x\r\ny", { from: 3, insert: inserted });
    const internal = stateOf("x\r\ny").update({ changes: { from: 3, insert: inserted } }).state;

    expect(result).toBe("x\r\nya\r\nb");
    expect(internal.doc.toString()).toBe("x\nya\nb");
    expect(internal.doc.toString()).not.toContain("\r");
  });

  it("elimina el salto cuando se unen dos líneas", () => {
    expect(textAfter("uno\r\ndos", { from: 3, to: 4 })).toBe("unodos");
  });

  it("recalcula los saltos al reemplazar varias líneas", () => {
    expect(textAfter("a\r\nb\r\nc\r\nd", { from: 1, to: 6, insert: "X\nY" })).toBe("aX\r\nYd");
  });

  it("no re-serializa el Markdown: el texto es el documento", () => {
    const content = "# Título\r\n\r\n- [x] tarea\r\n\r\n| a | b |\r\n| - | - |\r\n";
    const state = stateOf(content);

    expect(documentText(state)).toBe(content);
  });
});
