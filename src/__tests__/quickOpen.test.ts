import { describe, expect, it } from "vitest";
import {
  buildQuickOpenItems,
  filterQuickOpenItems,
  flattenFileTree,
  fuzzyMatchScore,
  normalizeForSearch,
} from "../lib/quickOpen";
import type { FileNode } from "../types/editor";

const SAMPLE_TREE: FileNode[] = [
  {
    name: "docs",
    path: "C:\\notas\\docs",
    isDirectory: true,
    children: [
      {
        name: "guía.md",
        path: "C:\\notas\\docs\\guía.md",
        isDirectory: false,
      },
      {
        name: "markdown-outline.md",
        path: "C:\\notas\\docs\\markdown-outline.md",
        isDirectory: false,
      },
    ],
  },
  {
    name: "árbol.md",
    path: "C:\\notas\\árbol.md",
    isDirectory: false,
  },
  {
    name: "README.md",
    path: "C:\\notas\\README.md",
    isDirectory: false,
  },
];

describe("quickOpen: construcción y deduplicación", () => {
  it("aplana recursivamente solo los archivos del árbol", () => {
    expect(flattenFileTree(SAMPLE_TREE).map((file) => file.name)).toEqual([
      "guía.md",
      "markdown-outline.md",
      "árbol.md",
      "README.md",
    ]);
  });

  it("combina carpeta abierta y recientes evitando duplicados entre variantes de ruta", () => {
    const items = buildQuickOpenItems(
      SAMPLE_TREE,
      [
        "c:/notas/docs/guía.md", // Mismo archivo con distinta barra y mayúscula de unidad.
        "C:\\otros\\diario.md",
        "C:\\otros\\diario.md", // Duplicado en recientes.
      ],
      "C:\\notas",
    );

    expect(items).toHaveLength(5);

    // Los recientes van primero (manteniendo la ruta relativa si pertenece a la carpeta abierta).
    expect(items[0]?.name).toBe("guía.md");
    expect(items[0]?.displayPath).toBe("docs/guía.md");
    expect(items[0]?.source).toBe("folder");

    expect(items[1]?.name).toBe("diario.md");
    expect(items[1]?.source).toBe("recent");
  });
});

describe("quickOpen: normalización y filtrado difuso", () => {
  it("normaliza ignorando mayúsculas y acentos", () => {
    expect(normalizeForSearch("Árbol de Guía.MD")).toBe("arbol de guia.md");
  });

  it("encuentra coincidencias difusas sin distinguir acentos ni mayúsculas", () => {
    const items = buildQuickOpenItems(SAMPLE_TREE, ["C:\\otros\\notas-rapidas.md"], "C:\\notas");

    expect(filterQuickOpenItems(items, "guia").map((item) => item.name)).toEqual(["guía.md"]);
    expect(filterQuickOpenItems(items, "ARBOL").map((item) => item.name)).toEqual(["árbol.md"]);
    expect(filterQuickOpenItems(items, "mdo").map((item) => item.name)).toEqual([
      "markdown-outline.md",
    ]);
    expect(filterQuickOpenItems(items, "docs/gui").map((item) => item.displayPath)).toEqual([
      "docs/guía.md",
    ]);
  });

  it("prioriza coincidencias exactas/de prefijo sobre coincidencias dispersas", () => {
    const exactScore = fuzzyMatchScore("notas", "notas");
    const prefixScore = fuzzyMatchScore("notas", "notas-trabajo");
    const scatteredScore = fuzzyMatchScore("notas", "n_o_t_a_s_largas");

    expect(exactScore).not.toBeNull();
    expect(prefixScore).not.toBeNull();
    expect(scatteredScore).not.toBeNull();
    expect(exactScore!).toBeGreaterThan(prefixScore!);
    expect(prefixScore!).toBeGreaterThan(scatteredScore!);
    expect(fuzzyMatchScore("xyz", "readme.md")).toBeNull();
  });

  it("con consulta vacía devuelve todos los elementos en su orden base", () => {
    const items = buildQuickOpenItems(SAMPLE_TREE, ["C:\\notas\\README.md"], "C:\\notas");
    const filtered = filterQuickOpenItems(items, "   ");

    expect(filtered).toHaveLength(items.length);
    expect(filtered[0]?.name).toBe("README.md");
  });
});
