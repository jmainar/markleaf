import { describe, expect, it } from "vitest";
import {
  toggleBold,
  toggleHeading,
  toggleInlineCode,
  toggleItalic,
  toggleLink,
  toggleStrikethrough,
} from "../editor/commands";
import { runCommand, stateWithCursor } from "./editorHelpers";

const apply = (
  content: string,
  selection: number | { anchor: number; head: number },
  command: Parameters<typeof runCommand>[1],
) => {
  const state = stateWithCursor(content, selection);
  const result = runCommand(state, command);
  return {
    applied: result.applied,
    text: result.state.doc.toString(),
    selection: [result.state.selection.main.from, result.state.selection.main.to],
  };
};

describe("comandos de marcas en línea", () => {
  it("envuelve la selección con negrita", () => {
    expect(apply("hola mundo", { anchor: 5, head: 10 }, toggleBold)).toEqual({
      applied: true,
      text: "hola **mundo**",
      selection: [7, 12],
    });
  });

  it("quita la negrita que rodea la selección", () => {
    expect(apply("hola **mundo**", { anchor: 7, head: 12 }, toggleBold)).toEqual({
      applied: true,
      text: "hola mundo",
      selection: [5, 10],
    });
  });

  it("quita la negrita cuando la selección incluye los marcadores", () => {
    expect(apply("hola **mundo**", { anchor: 5, head: 14 }, toggleBold)).toEqual({
      applied: true,
      text: "hola mundo",
      selection: [5, 10],
    });
  });

  it("inserta marcadores vacíos con el cursor en medio", () => {
    expect(apply("hola", 4, toggleBold)).toEqual({
      applied: true,
      text: "hola****",
      selection: [6, 6],
    });
  });

  it.each([
    ["cursiva", toggleItalic, "*"],
    ["tachado", toggleStrikethrough, "~~"],
    ["código inline", toggleInlineCode, "`"],
  ] as const)("alterna %s", (_name, command, marker) => {
    const wrapped = apply("texto", { anchor: 0, head: 5 }, command);
    expect(wrapped.text).toBe(`${marker}texto${marker}`);
    expect(wrapped.selection).toEqual([marker.length, 5 + marker.length]);

    const [anchor, head] = wrapped.selection;
    const unwrapped = apply(wrapped.text, { anchor: anchor ?? 0, head: head ?? 0 }, command);
    expect(unwrapped.text).toBe("texto");
    expect(unwrapped.selection).toEqual([0, 5]);
  });

  it("no hace nada si no hay forma de despachar", () => {
    const state = stateWithCursor("hola", { anchor: 0, head: 4 });
    expect(toggleBold({ state })).toBe(false);
    expect(toggleLink({ state })).toBe(false);
    expect(toggleHeading({ state }, 1)).toBe(false);
  });
});

describe("comando de enlace", () => {
  it("convierte la selección en enlace y selecciona la URL", () => {
    expect(apply("ver texto", { anchor: 4, head: 9 }, toggleLink)).toEqual({
      applied: true,
      text: "ver [texto](url)",
      selection: [12, 15],
    });
  });

  it("inserta un enlace vacío con el cursor en la URL", () => {
    expect(apply("ver ", 4, toggleLink)).toEqual({
      applied: true,
      text: "ver [](url)",
      selection: [7, 10],
    });
  });

  it("devuelve a texto plano un enlace seleccionado por completo", () => {
    expect(apply("ver [texto](url)", { anchor: 4, head: 16 }, toggleLink)).toEqual({
      applied: true,
      text: "ver texto",
      selection: [4, 9],
    });
  });
});

describe("comando de encabezado", () => {
  it("añade y quita el encabezado del nivel indicado", () => {
    const added = apply("titulo", 0, (target) => toggleHeading(target, 1));
    expect(added.text).toBe("# titulo");

    const removed = apply(added.text, 0, (target) => toggleHeading(target, 1));
    expect(removed.text).toBe("titulo");
  });

  it("cambia de nivel si la línea ya es un encabezado", () => {
    expect(apply("## titulo", 0, (target) => toggleHeading(target, 1)).text).toBe("# titulo");
    expect(apply("# titulo", 0, (target) => toggleHeading(target, 3)).text).toBe("### titulo");
  });

  it("aplica el encabezado a todas las líneas seleccionadas", () => {
    const result = apply("uno\ndos", { anchor: 0, head: 7 }, (target) => toggleHeading(target, 2));
    expect(result.text).toBe("## uno\n## dos");
  });

  it("no incluye la línea siguiente si la selección termina en su inicio", () => {
    const result = apply("uno\ndos", { anchor: 0, head: 4 }, (target) => toggleHeading(target, 1));
    expect(result.text).toBe("# uno\ndos");
  });

  it("rechaza niveles fuera de rango", () => {
    const state = stateWithCursor("titulo", 0);
    expect(toggleHeading({ state, dispatch: () => undefined }, 0)).toBe(false);
    expect(toggleHeading({ state, dispatch: () => undefined }, 7)).toBe(false);
  });
});
