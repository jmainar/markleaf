import { syntaxTree } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import { stateWithCursor } from "./editorHelpers";

function nodeNames(content: string): string[] {
  const state = stateWithCursor(content, 0);
  const names: string[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      names.push(node.name);
    },
  });
  return names;
}

describe("extensión de notas al pie", () => {
  it("reconoce referencias y definiciones", () => {
    const names = nodeNames("nota[^1] y otra[^larga].\n\n[^1]: def **negrita**\n\nfin\n");

    expect(names.filter((name) => name === "FootnoteReference")).toHaveLength(2);
    expect(names).toContain("FootnoteDefinition");
    expect(names).toContain("FootnoteLabel");
    // El contenido de la definición se sigue parseando como Markdown.
    expect(names).toContain("StrongEmphasis");
  });

  it("no interfiere con enlaces normales", () => {
    const names = nodeNames("[texto](https://ejemplo.com) y https://ejemplo.com/auto\n");

    expect(names).toContain("Link");
    expect(names).toContain("URL");
    expect(names).not.toContain("FootnoteReference");
  });

  it("ignora corchetes que no son notas al pie", () => {
    expect(nodeNames("[^ sin cerrar y [texto]\n")).not.toContain("FootnoteReference");
  });

  it("separa definiciones consecutivas y párrafos siguientes", () => {
    const content = "[^1]: una\n[^2]: otra\nPárrafo normal.\n";
    const state = stateWithCursor(content, 0);
    const definitions: { from: number; to: number }[] = [];

    syntaxTree(state).iterate({
      enter(node) {
        if (node.name === "FootnoteDefinition") {
          definitions.push({ from: node.from, to: node.to });
        }
      },
    });

    expect(definitions).toEqual([
      { from: 0, to: 9 },
      { from: 10, to: 20 },
    ]);
  });
});
