import { describe, expect, it } from "vitest";
import { SAMPLE_DOCUMENT } from "../editor/sampleDocument";
import { isLineActive, isRangeActive } from "../editor/livePreview/activeRanges";
import {
  buildBlockDecorations,
  computeBlockPreview,
  toggleTaskMarker,
} from "../editor/livePreview/blocks";
import {
  buildInlineMarkDecorations,
  computeInlinePreview,
  findLinkAt,
  toOpenableUrl,
} from "../editor/livePreview/inlineMarks";
import { allRanges, runCommand, stateWithCursor, toTuples } from "./editorHelpers";

const inline = (content: string, cursor?: number | { anchor: number; head: number }) => {
  const state = stateWithCursor(content, cursor);
  return computeInlinePreview(state, allRanges(state));
};

const blocks = (content: string, cursor?: number | { anchor: number; head: number }) => {
  const state = stateWithCursor(content, cursor);
  return computeBlockPreview(state, allRanges(state));
};

const classesOf = (preview: { lineClasses: { lineFrom: number; className: string }[] }) =>
  preview.lineClasses.map((item) => `${item.lineFrom}:${item.className}`).sort();

describe("rangos activos", () => {
  it("considera activo un rango cuando el cursor lo toca o está dentro", () => {
    // "hola **mundo**": nodo StrongEmphasis en [5, 14).
    expect(isRangeActive(stateWithCursor("hola **mundo**", 0), 5, 14)).toBe(false);
    expect(isRangeActive(stateWithCursor("hola **mundo**", 4), 5, 14)).toBe(false);
    expect(isRangeActive(stateWithCursor("hola **mundo**", 5), 5, 14)).toBe(true);
    expect(isRangeActive(stateWithCursor("hola **mundo**", 8), 5, 14)).toBe(true);
    expect(isRangeActive(stateWithCursor("hola **mundo**", 14), 5, 14)).toBe(true);
  });

  it("considera activa una selección que toca el extremo del rango", () => {
    const touching = stateWithCursor("hola **mundo**", { anchor: 0, head: 5 });
    const before = stateWithCursor("hola **mundo**", { anchor: 0, head: 4 });

    expect(isRangeActive(touching, 5, 14)).toBe(true);
    expect(isRangeActive(before, 5, 14)).toBe(false);
  });

  it("sabe si el cursor está en una línea", () => {
    const state = stateWithCursor("uno\ndos", 3);
    const [first, second] = [state.doc.line(1), state.doc.line(2)];

    expect(isLineActive(state, first)).toBe(true);
    expect(isLineActive(state, second)).toBe(false);

    const onSecond = stateWithCursor("uno\ndos", 4);
    expect(isLineActive(onSecond, onSecond.doc.line(1))).toBe(false);
    expect(isLineActive(onSecond, onSecond.doc.line(2))).toBe(true);
  });
});

describe("marcas en línea", () => {
  it("oculta los marcadores de negrita cuando el cursor está fuera", () => {
    const preview = inline("hola **mundo**", 0);

    expect(toTuples(preview.hidden)).toEqual([
      [5, 7],
      [12, 14],
    ]);
    expect(preview.styled).toEqual([{ from: 7, to: 12, className: "cm-lp-strong" }]);
  });

  it("muestra la sintaxis cuando el cursor entra o toca el nodo", () => {
    expect(inline("hola **mundo**", 8).hidden).toEqual([]);
    expect(inline("hola **mundo**", 5).hidden).toEqual([]);
    expect(inline("hola **mundo**", 14).hidden).toEqual([]);
    // El texto sigue estilizado aunque la sintaxis esté visible.
    expect(inline("hola **mundo**", 8).styled).toEqual([
      { from: 7, to: 12, className: "cm-lp-strong" },
    ]);
  });

  it("oculta negrita, cursiva, tachado y código inline", () => {
    // El cursor está en "fin", fuera de todos los nodos con marcas.
    const preview = inline("**b** *i* ~~s~~ `c`\n\nfin", 24);

    expect(toTuples(preview.hidden)).toEqual([
      [0, 2],
      [3, 5],
      [6, 7],
      [8, 9],
      [10, 12],
      [13, 15],
      [16, 17],
      [18, 19],
    ]);
    expect(preview.styled.map((item) => [item.from, item.to, item.className])).toEqual([
      [2, 3, "cm-lp-strong"],
      [7, 8, "cm-lp-em"],
      [12, 13, "cm-lp-strike"],
      [17, 18, "cm-lp-code"],
    ]);
  });

  it("solo revela el nodo que contiene el cursor", () => {
    const preview = inline("**b** *i* ~~s~~ `c`", 2);

    expect(toTuples(preview.hidden)).toEqual([
      [6, 7],
      [8, 9],
      [10, 12],
      [13, 15],
      [16, 17],
      [18, 19],
    ]);
  });

  it("admite cursiva con guiones bajos", () => {
    const preview = inline("_cursiva_\n\nfin", 13);

    expect(toTuples(preview.hidden)).toEqual([
      [0, 1],
      [8, 9],
    ]);
    expect(preview.styled).toEqual([{ from: 1, to: 8, className: "cm-lp-em" }]);
  });

  it("no oculta nada en texto sin marcas", () => {
    const preview = inline("texto plano", 3);

    expect(preview.hidden).toEqual([]);
    expect(preview.styled).toEqual([]);
  });
});

describe("enlaces", () => {
  it("oculta corchetes y destino, y estiliza el texto", () => {
    const preview = inline("[texto](https://ejemplo.com)\n\nfin", 32);

    expect(toTuples(preview.hidden)).toEqual([
      [0, 1],
      [6, 28],
    ]);
    expect(preview.styled).toEqual([{ from: 1, to: 6, className: "cm-lp-link" }]);
  });

  it("revela el enlace completo cuando el cursor está dentro", () => {
    expect(inline("[texto](https://ejemplo.com)", 3).hidden).toEqual([]);
    expect(inline("[texto](https://ejemplo.com)", 20).hidden).toEqual([]);
    expect(inline("[texto](https://ejemplo.com)", 28).hidden).toEqual([]);
  });

  it("estiliza autolinks sin ocultar texto", () => {
    const bare = inline("ver https://ejemplo.com/auto", 0);
    expect(bare.hidden).toEqual([]);
    expect(bare.styled).toEqual([{ from: 4, to: 28, className: "cm-lp-link" }]);

    const angle = inline("<https://ejemplo.com>", 0);
    expect(angle.hidden).toEqual([]);
    expect(angle.styled).toEqual([{ from: 1, to: 20, className: "cm-lp-link" }]);
  });

  it("encuentra el enlace de una posición", () => {
    const state = stateWithCursor("[texto](https://ejemplo.com) y https://ejemplo.com/auto", 0);

    expect(findLinkAt(state, 3)).toEqual({
      from: 0,
      to: 28,
      url: "https://ejemplo.com",
    });
    expect(findLinkAt(state, 20)?.url).toBe("https://ejemplo.com");
    expect(findLinkAt(state, 35)?.url).toBe("https://ejemplo.com/auto");
    expect(findLinkAt(state, 30)).toBeNull();
  });

  it("solo resuelve enlaces con esquemas seguros", () => {
    expect(toOpenableUrl("https://ejemplo.com")).toBe("https://ejemplo.com");
    expect(toOpenableUrl("http://ejemplo.com")).toBe("http://ejemplo.com");
    expect(toOpenableUrl("www.ejemplo.com")).toBe("https://www.ejemplo.com");
    expect(toOpenableUrl("hola@ejemplo.com")).toBe("mailto:hola@ejemplo.com");
    expect(toOpenableUrl("mailto:hola@ejemplo.com")).toBe("mailto:hola@ejemplo.com");

    expect(toOpenableUrl("javascript:alert(1)")).toBeNull();
    expect(toOpenableUrl("file:///C:/notas.md")).toBeNull();
    expect(toOpenableUrl("data:text/html,<script>")).toBeNull();
    expect(toOpenableUrl("")).toBeNull();

    const unsafe = stateWithCursor("[x](javascript:alert(1))", 0);
    expect(findLinkAt(unsafe, 2)).toBeNull();
  });
});

describe("bloques: encabezados, citas y separadores", () => {
  it("oculta las almohadillas del encabezado cuando el cursor no está en la línea", () => {
    const preview = blocks("# Título\n\n## Sub\n\n### Tercer nivel", 0);

    expect(toTuples(preview.hidden)).toEqual([
      [10, 13],
      [18, 22],
    ]);
    expect(classesOf(preview)).toEqual(["0:cm-lp-h1", "10:cm-lp-h2", "18:cm-lp-h3"]);
  });

  it("revela las almohadillas de la línea activa", () => {
    expect(toTuples(blocks("# Título\n\n## Sub\n\n### Tercer nivel", 11).hidden)).toEqual([
      [0, 2],
      [18, 22],
    ]);
    expect(toTuples(blocks("# Título\n\n## Sub\n\n### Tercer nivel", 18).hidden)).toEqual([
      [0, 2],
      [10, 13],
    ]);
  });

  it("oculta también la secuencia de cierre", () => {
    expect(toTuples(blocks("# Título #\n\nfin", 13).hidden)).toEqual([
      [0, 2],
      [8, 10],
    ]);
  });

  it("oculta los marcadores de cita fuera de la línea activa", () => {
    const outside = blocks("> cita\n> otra\n\nfin", 0);
    expect(toTuples(outside.hidden)).toEqual([[7, 9]]);
    expect(classesOf(outside)).toEqual(["0:cm-lp-quote", "7:cm-lp-quote"]);

    const inside = blocks("> cita\n> otra\n\nfin", 9);
    expect(toTuples(inside.hidden)).toEqual([[0, 2]]);

    const nested = blocks("> > cita\n\nfin", 12);
    expect(toTuples(nested.hidden)).toEqual([
      [0, 2],
      [2, 4],
    ]);
  });

  it("sustituye el separador por un widget cuando la línea está inactiva", () => {
    const inactive = blocks("texto\n\n---\n\nfin", 0);
    expect(inactive.widgets).toEqual([{ from: 7, to: 10, kind: "hr" }]);
    expect(classesOf(inactive)).toContain("7:cm-lp-hr-line");

    const active = blocks("texto\n\n---\n\nfin", 8);
    expect(active.widgets).toEqual([]);
    expect(classesOf(active)).toContain("7:cm-lp-hr-source");
  });
});

describe("bloques: listas y tareas", () => {
  it("sustituye los marcadores de lista por un punto", () => {
    const inactive = blocks("- uno\n- dos\n\nfin", 16);
    expect(inactive.widgets).toEqual([
      { from: 0, to: 2, kind: "bullet" },
      { from: 6, to: 8, kind: "bullet" },
    ]);

    const active = blocks("- uno\n- dos\n\nfin", 0);
    expect(active.widgets).toEqual([{ from: 6, to: 8, kind: "bullet" }]);
  });

  it("deja visibles los números de las listas ordenadas", () => {
    expect(blocks("1. uno\n2. dos\n\nfin", 16).widgets).toEqual([]);
  });

  it("sustituye las tareas por casillas interactivas", () => {
    const inactive = blocks("- [ ] pendiente\n- [x] hecha\n\nfin", 31);

    expect(inactive.widgets).toEqual([
      { from: 0, to: 6, kind: "checkbox", checked: false, markerPos: 2 },
      { from: 16, to: 22, kind: "checkbox", checked: true, markerPos: 18 },
    ]);
    expect(classesOf(inactive)).toEqual([
      "0:cm-lp-task",
      "16:cm-lp-task",
      "16:cm-lp-task-done",
    ]);

    const active = blocks("- [ ] pendiente\n- [x] hecha\n\nfin", 0);
    expect(active.widgets).toEqual([
      { from: 16, to: 22, kind: "checkbox", checked: true, markerPos: 18 },
    ]);
  });

  it("alterna el carácter real de la casilla en el documento", () => {
    const state = stateWithCursor("- [ ] pendiente", 0);

    const marked = runCommand(state, (target) => toggleTaskMarker(target, 2));
    expect(marked.applied).toBe(true);
    expect(marked.state.doc.toString()).toBe("- [x] pendiente");

    const unmarked = runCommand(marked.state, (target) => toggleTaskMarker(target, 2));
    expect(unmarked.state.doc.toString()).toBe("- [ ] pendiente");

    // Solo se alterna dentro de un `TaskMarker`.
    expect(toggleTaskMarker({ state }, 5)).toBe(false);
  });
});

describe("bloques: código", () => {
  it("oculta las vallas y muestra el lenguaje cuando el cursor está fuera", () => {
    const outside = blocks("```ts\nconst x = 1;\n```\n\nfin", 27);

    expect(outside.widgets).toEqual([
      { from: 0, to: 5, kind: "code-language", language: "ts" },
    ]);
    expect(toTuples(outside.hidden)).toEqual([[19, 22]]);
    expect(classesOf(outside)).toEqual([
      "0:cm-lp-codeblock",
      "0:cm-lp-codeblock-first",
      "19:cm-lp-codeblock",
      "19:cm-lp-codeblock-last",
      "6:cm-lp-codeblock",
    ]);
  });

  it("revela el bloque completo cuando el cursor está dentro", () => {
    const inside = blocks("```ts\nconst x = 1;\n```\n\nfin", 8);

    expect(inside.widgets).toEqual([]);
    expect(inside.hidden).toEqual([]);
  });

  it("oculta ambas vallas si el bloque no indica lenguaje", () => {
    const outside = blocks("```\ncode\n```\n\nfin", 17);

    expect(outside.widgets).toEqual([]);
    expect(toTuples(outside.hidden)).toEqual([
      [0, 3],
      [9, 12],
    ]);
  });
});

describe("límites de la Fase 3", () => {
  it("no toca tablas ni notas al pie (Fase 4)", () => {
    const table = blocks("| a | b |\n| - | - |\n| 1 | 2 |\n\nfin", 29);
    expect(table.hidden).toEqual([]);
    expect(table.widgets).toEqual([]);

    const footnote = blocks("nota[^1]\n\n[^1]: def\n\nfin", 22);
    expect(footnote.hidden).toEqual([]);
    expect(footnote.widgets).toEqual([]);
  });
});

describe("construcción de decoraciones", () => {
  it("no genera decoraciones solapadas en ninguna posición del documento de ejemplo", () => {
    const base = stateWithCursor(SAMPLE_DOCUMENT, 0);

    for (let pos = 0; pos <= base.doc.length; pos++) {
      const state = base.update({ selection: { anchor: pos } }).state;
      expect(() => buildInlineMarkDecorations(state, allRanges(state))).not.toThrow();
      expect(() => buildBlockDecorations(state, allRanges(state))).not.toThrow();
    }
  });

  it("produce decoraciones para el documento de ejemplo con el cursor al inicio", () => {
    const state = stateWithCursor(SAMPLE_DOCUMENT, 0);

    expect(buildInlineMarkDecorations(state, allRanges(state)).size).toBeGreaterThan(0);
    expect(buildBlockDecorations(state, allRanges(state)).size).toBeGreaterThan(0);
  });
});
