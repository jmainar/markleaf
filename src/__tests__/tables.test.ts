import { describe, expect, it } from "vitest";
import { setDocumentPathEffect } from "../editor/documentInfo";
import { imageSourceConverter } from "../editor/livePreview/images";
import {
  computeTablePreview,
  parseAlignment,
  parseGfmTable,
  parseInlineMarkdown,
  renderInlineMarkdown,
  splitTableRow,
  tablesField,
} from "../editor/livePreview/tables";
import { t } from "../i18n";
import { decorationEntries, stateWithCursor, toTuples, withCursor } from "./editorHelpers";

const TABLE_DOC = ["texto", "", "| a | b |", "| :--- | ---: |", "| 1 | 2 |", "", "fin"].join("\n");

describe("parseo de tablas GFM", () => {
  it("divide filas con pipes opcionales y recorta las celdas", () => {
    expect(splitTableRow("| a | b |")).toEqual(["a", "b"]);
    expect(splitTableRow("a | b")).toEqual(["a", "b"]);
    expect(splitTableRow("  |  espaciado  |  |  ")).toEqual(["espaciado", ""]);
  });

  it("convierte los pipes escapados en pipes literales", () => {
    expect(splitTableRow("| a \\| b | c |")).toEqual(["a | b", "c"]);
    expect(splitTableRow("| fin \\|")).toEqual(["fin |"]);
    expect(splitTableRow("| barra \\\\|")).toEqual(["barra \\\\"]);
    expect(splitTableRow("| a\\|| b |")).toEqual(["a|", "b"]);
  });

  it("admite tablas solo de cabecera, celdas totalmente vacías y saltos CRLF", () => {
    const headerOnly = parseGfmTable("| Solo | Cabecera |\r\n| :--- | ---: |");
    expect(headerOnly).not.toBeNull();
    expect(headerOnly?.rows).toEqual([["Solo", "Cabecera"]]);
    expect(headerOnly?.alignments).toEqual(["left", "right"]);

    const emptyCells = parseGfmTable("| A | B | C |\r\n| --- | --- | --- |\r\n| | | |");
    expect(emptyCells?.rows).toEqual([
      ["A", "B", "C"],
      ["", "", ""],
    ]);
  });

  it("interpreta las cuatro alineaciones", () => {
    expect(parseAlignment(":---")).toBe("left");
    expect(parseAlignment(":---:")).toBe("center");
    expect(parseAlignment("---:")).toBe("right");
    expect(parseAlignment("---")).toBe("none");
    expect(parseAlignment(":-")).toBe("left");
    expect(parseAlignment("abc")).toBeNull();
    expect(parseAlignment("")).toBeNull();
  });

  it("parsea cabecera, delimitador, alineaciones y celdas vacías", () => {
    const table = parseGfmTable(["| Fase | Notas |", "| :--- | :---: |", "| 3 | `editor` |", "| 4 | |"].join("\n"));

    expect(table).not.toBeNull();
    expect(table?.columnCount).toBe(2);
    expect(table?.alignments).toEqual(["left", "center"]);
    expect(table?.rows).toEqual([
      ["Fase", "Notas"],
      ["3", "`editor`"],
      ["4", ""],
    ]);
  });

  it("rellena las filas con menos celdas e ignora las sobrantes", () => {
    const table = parseGfmTable(["| a | b |", "| --- | --- |", "| 1 |", "| 1 | 2 | 3 |"].join("\n"));

    expect(table?.rows).toEqual([
      ["a", "b"],
      ["1", ""],
      ["1", "2"],
    ]);
  });

  it("conserva los pipes escapados dentro de las celdas", () => {
    const table = parseGfmTable(["| a | b |", "| --- | --- |", "| x \\| y | z |"].join("\n"));

    expect(table?.rows[1]).toEqual(["x | y", "z"]);
  });

  it("rechaza lo que no es una tabla GFM", () => {
    expect(parseGfmTable("| a | b |\n| 1 | 2 |")).toBeNull();
    expect(parseGfmTable("| a | b |\n| --- |\n| 1 | 2 |")).toBeNull();
    expect(parseGfmTable("| a | b |\n| --- | abc |\n| 1 | 2 |")).toBeNull();
    expect(parseGfmTable("| a |")).toBeNull();
  });
});

describe("formato inline dentro de celdas", () => {
  it("parsea negrita, cursiva, tachado, código y enlaces", () => {
    const nodes = parseInlineMarkdown("**b** *i* ~~s~~ `c` [l](https://ejemplo.com) https://ejemplo.com/auto");

    expect(nodes.map((node) => node.type)).toEqual([
      "strong",
      "text",
      "em",
      "text",
      "del",
      "text",
      "code",
      "text",
      "link",
      "text",
      "link",
    ]);
    expect(nodes[0]).toEqual({ type: "strong", children: [{ type: "text", text: "b" }] });
    expect(nodes[6]).toEqual({ type: "code", text: "c" });
    expect(nodes[8]).toMatchObject({ type: "link", href: "https://ejemplo.com" });
  });

  it("admite anidamiento e imágenes inline en celdas", () => {
    const nodes = parseInlineMarkdown("**a *b* c** ![alt](assets/x.png)");

    expect(nodes[0]).toMatchObject({
      type: "strong",
      children: [{ type: "text", text: "a " }, { type: "em", children: [{ type: "text", text: "b" }] }, { type: "text", text: " c" }],
    });
    expect(nodes[1]).toEqual({ type: "text", text: " " });
    expect(nodes[2]).toEqual({ type: "image", alt: "alt", destination: "assets/x.png" });

    const spaced = parseInlineMarkdown('![foto](<assets/mi foto.png> "título")');
    expect(spaced).toEqual([{ type: "image", alt: "foto", destination: "assets/mi foto.png" }]);
  });

  it("renderiza en DOM sin HTML inyectado y sin enlaces inseguros", () => {
    const parent = document.createElement("div");
    renderInlineMarkdown(
      parent,
      parseInlineMarkdown("**negrita** <script>alert(1)</script> [malo](javascript:alert(1))"),
    );

    expect(parent.querySelector("strong")?.textContent).toBe("negrita");
    expect(parent.querySelector("script")).toBeNull();
    expect(parent.textContent).toContain("<script>alert(1)</script>");
    expect(parent.querySelector("a")).toBeNull();
    expect(parent.querySelector("span.cm-lp-link")?.textContent).toBe("malo");
  });
});

describe("detección del rango activo en tablas", () => {
  it("renderiza la tabla mientras la selección no la toca", () => {
    const state = stateWithCursor(TABLE_DOC, 47);
    const preview = computeTablePreview(state);

    expect(preview).toHaveLength(1);
    expect(preview[0]).toMatchObject({ from: 7, to: 42, rowStarts: [7, 17, 33] });
    expect(preview[0]?.table.alignments).toEqual(["left", "right"]);
    expect(preview[0]?.table.rows).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("revela la fuente cuando el cursor entra o toca la tabla", () => {
    const base = stateWithCursor(TABLE_DOC, 47);

    expect(computeTablePreview(withCursor(base, 7))).toEqual([]);
    expect(computeTablePreview(withCursor(base, 20))).toEqual([]);
    expect(computeTablePreview(withCursor(base, 42))).toEqual([]);

    // Fuera de la tabla (antes y después) sí se renderiza.
    expect(computeTablePreview(withCursor(base, 6))).toHaveLength(1);
    expect(computeTablePreview(withCursor(base, 43))).toHaveLength(1);
  });

  it("revela la fuente con una selección que toca el rango", () => {
    const state = stateWithCursor(TABLE_DOC, { anchor: 0, head: 8 });

    expect(computeTablePreview(state)).toEqual([]);
  });

  it("no renderiza tablas que no ocupan líneas completas", () => {
    const doc = "- | a | b |\n  | --- | --- |\n\nfin";
    const state = stateWithCursor(doc, doc.length);

    expect(computeTablePreview(state)).toEqual([]);
  });

  it("el StateField alterna entre widget y texto fuente", () => {
    const base = stateWithCursor(TABLE_DOC, 47);

    const rendered = decorationEntries(base.field(tablesField), base.doc.length);
    expect(rendered).toHaveLength(1);
    expect([rendered[0]?.from, rendered[0]?.to]).toEqual([7, 42]);
    expect(rendered[0]?.value.spec.block).toBe(true);
    expect(rendered[0]?.value.spec.widget?.toDOM().className).toBe("cm-lp-table-wrap");

    expect(decorationEntries(withCursor(base, 20).field(tablesField), base.doc.length)).toEqual([]);
  });

  it("el widget de tabla aplica alineaciones y formato inline", () => {
    const doc = "| Fase | Notas |\n| :--- | :---: |\n| **3** | `editor` |\n\nfin";
    const state = stateWithCursor(doc, doc.length);
    const [entry] = decorationEntries(state.field(tablesField), doc.length);
    const dom = entry?.value.spec.widget?.toDOM() as HTMLElement;

    expect(dom.querySelectorAll("th")).toHaveLength(2);
    expect(dom.querySelector("th")?.style.textAlign).toBe("left");
    expect(dom.querySelectorAll("th")[1]?.style.textAlign).toBe("center");
    expect(dom.querySelector("td strong")?.textContent).toBe("3");
    expect(dom.querySelector("td code")?.textContent).toBe("editor");
  });

  it("las marcas en línea dentro de una tabla renderizada no se decoran por separado", () => {
    const doc = "| a |\n| --- |\n| **b** |\n\nfin";
    const state = stateWithCursor(doc, doc.length);
    const table = computeTablePreview(state);

    expect(toTuples(table)).toEqual([[0, 23]]);
    // Las marcas `**` de la celda no se ocultan por separado.
    expect(
      stateWithCursor(doc, doc.length).field(tablesField).size,
    ).toBeGreaterThan(0);
  });

  it("renderiza imágenes locales y remotas dentro de celdas y las actualiza al fijar la ruta del documento", () => {
    const doc = "| Imagen | Remota |\n| --- | --- |\n| ![logo](assets/logo.png) | ![web](https://ejemplo.com/a.png) |\n\nfin";
    const convert = (path: string) => `asset:${path}`;

    // Sin documento guardado, la imagen local muestra marcador y la remota se renderiza como <img>.
    const unsaved = stateWithCursor(doc, doc.length, imageSourceConverter.of(convert));
    const [unsavedEntry] = decorationEntries(unsaved.field(tablesField), doc.length);
    const unsavedDom = unsavedEntry?.value.spec.widget?.toDOM() as HTMLElement;

    const unsavedCells = unsavedDom.querySelectorAll("td");
    expect(unsavedCells[0]?.querySelector(".cm-lp-image-placeholder")?.getAttribute("title")).toContain(
      t("editor.image.noDocument"),
    );
    const remoteImg = unsavedCells[1]?.querySelector("img.cm-lp-table-image") as HTMLImageElement | null;
    expect(remoteImg?.getAttribute("src")).toBe("https://ejemplo.com/a.png");
    expect(remoteImg?.alt).toBe("web");

    // Al guardar/fijar la ruta del documento, la tabla reconstruye el widget con la imagen local resuelta.
    const saved = unsaved.update({
      effects: setDocumentPathEffect.of("C:\\Users\\Ana\\Notas\\doc.md"),
    }).state;
    const [savedEntry] = decorationEntries(saved.field(tablesField), doc.length);
    const savedDom = savedEntry?.value.spec.widget?.toDOM() as HTMLElement;
    const localImg = savedDom.querySelector("td img.cm-lp-table-image") as HTMLImageElement | null;

    expect(localImg?.getAttribute("src")).toBe("asset:C:\\Users\\Ana\\Notas\\assets\\logo.png");
    expect(localImg?.alt).toBe("logo");
  });
});
