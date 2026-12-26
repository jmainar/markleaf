import { describe, expect, it } from "vitest";
import {
  extractOutline,
  findActiveOutlineIndex,
  findActiveOutlineItem,
} from "../lib/markdownOutline";

describe("markdownOutline: extractOutline", () => {
  it("extrae encabezados ATX de H1 a H6 con rangos exactos", () => {
    const md = [
      "# Uno",
      "Texto normal",
      "## Dos",
      "### Tres",
      "#### Cuatro",
      "##### Cinco",
      "###### Seis",
    ].join("\n");

    const items = extractOutline(md);

    expect(items.map(({ level, text }) => ({ level, text }))).toEqual([
      { level: 1, text: "Uno" },
      { level: 2, text: "Dos" },
      { level: 3, text: "Tres" },
      { level: 4, text: "Cuatro" },
      { level: 5, text: "Cinco" },
      { level: 6, text: "Seis" },
    ]);

    for (const item of items) {
      expect(md.slice(item.from, item.to)).toMatch(/^#{1,6} /);
      expect(md.slice(item.from, item.to)).toContain(item.text);
    }
  });

  it("ignora bloques de código delimitados por ``` y ~~~", () => {
    const md = [
      "# Inicio",
      "",
      "```bash",
      "# Esto es un comentario, no un encabezado",
      "## Tampoco este",
      "```",
      "",
      "## Sección real",
      "",
      "~~~markdown",
      "# Encabezado dentro de virgulillas",
      "~~~",
      "",
      "````markdown",
      "```",
      "# Todavía dentro de la cerca de 4 backticks",
      "````",
      "",
      "### Final",
    ].join("\n");

    const items = extractOutline(md);

    expect(items.map(({ level, text }) => [level, text])).toEqual([
      [1, "Inicio"],
      [2, "Sección real"],
      [3, "Final"],
    ]);
  });

  it("maneja saltos CRLF, BOM inicial, hashes de cierre y casos límite CommonMark", () => {
    const md = [
      "\uFEFF# Título con BOM ###",
      "   ## Con hasta 3 espacios  ##  ",
      "    # Cuatro espacios es código indentado",
      "#SinEspacioNoEsEncabezado",
      "####### Siete almohadillas no son H6",
      "###    ",
      "## ####",
      "## Sección final",
    ].join("\r\n");

    const items = extractOutline(md);

    expect(items.map(({ level, text }) => [level, text])).toEqual([
      [1, "Título con BOM"],
      [2, "Con hasta 3 espacios"],
      [2, "Sección final"],
    ]);
    expect(md.slice(items[2]!.from, items[2]!.to)).toBe("## Sección final");
  });

  it("devuelve lista vacía si el documento está vacío o sin encabezados", () => {
    expect(extractOutline("")).toEqual([]);
    expect(extractOutline("Solo un párrafo\ncon dos líneas.")).toEqual([]);
  });
});

describe("markdownOutline: encabezado activo según el cursor", () => {
  const md = ["Introducción", "", "# Primero", "párrafo uno", "", "## Segundo", "párrafo dos"].join(
    "\n",
  );
  const items = extractOutline(md);

  it("devuelve -1 / null cuando el cursor está antes del primer encabezado o la lista está vacía", () => {
    expect(findActiveOutlineIndex([], 0)).toBe(-1);
    expect(findActiveOutlineItem([], 0)).toBeNull();
    expect(findActiveOutlineIndex(items, 0)).toBe(-1);
    expect(findActiveOutlineIndex(items, items[0]!.from - 1)).toBe(-1);
  });

  it("localiza el encabezado activo para cualquier posición del cursor", () => {
    expect(findActiveOutlineIndex(items, items[0]!.from)).toBe(0);
    expect(findActiveOutlineItem(items, items[0]!.to + 4)?.text).toBe("Primero");
    expect(findActiveOutlineIndex(items, items[1]!.from - 1)).toBe(0);
    expect(findActiveOutlineIndex(items, items[1]!.from)).toBe(1);
    expect(findActiveOutlineItem(items, md.length)?.text).toBe("Segundo");
  });
});
