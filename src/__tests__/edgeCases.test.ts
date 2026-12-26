import { describe, expect, it } from "vitest";
import { countWords } from "../components/StatusBar";
import { createEditorState } from "../editor/createEditor";
import { documentText } from "../editor/lineEndings";
import { resolveImageSource } from "../editor/livePreview/images";
import { extractOutline, findActiveOutlineIndex } from "../lib/markdownOutline";
import { dirname, joinPath, normalizePathKey, relativeToFolder, resolveAssetPath } from "../lib/paths";

const CONVERT = (path: string) => `asset:${path}`;

describe("Casos límite de Fase 6", () => {
  it("maneja correctamente archivos vacíos sin fallos", () => {
    const state = createEditorState({ content: "" });
    expect(documentText(state)).toBe("");
    expect(extractOutline("")).toEqual([]);
    expect(findActiveOutlineIndex([], 0)).toBe(-1);
    expect(countWords("")).toBe(0);
    expect(countWords("   \r\n\t  ")).toBe(0);
  });

  it("procesa documentos largos (>500 KB) preservando CRLF, outline y conteo de palabras", () => {
    const section = [
      "## Sección de prueba con acentos áéíóú",
      "",
      "Párrafo largo con **negrita**, *cursiva*, `código` y [enlace](https://ejemplo.com) para probar rendimiento real.",
      "",
      "| Columna A | Columna B |",
      "| :--- | ---: |",
      "| valor \\| uno | |",
      "",
    ].join("\r\n");

    // ~600 KB de Markdown con CRLF
    const repeatCount = 2600;
    const largeDoc = section.repeat(repeatCount);
    expect(largeDoc.length).toBeGreaterThan(500_000);

    const state = createEditorState({ content: largeDoc, mode: "source" });
    expect(documentText(state)).toBe(largeDoc);

    const outline = extractOutline(state.doc.toString());
    expect(outline).toHaveLength(repeatCount);
    expect(outline[0]?.text).toBe("Sección de prueba con acentos áéíóú");
    expect(findActiveOutlineIndex(outline, state.doc.length)).toBe(repeatCount - 1);

    const words = countWords(state.doc.toString());
    expect(words).toBeGreaterThan(repeatCount * 20);
  });

  it("resuelve rutas con espacios y acentos en Windows, macOS y Linux", () => {
    const winDoc = "C:\\Users\\José Ángel\\Mis Notas\\café resumen.md";
    const macDoc = "/Users/José Ángel/Mis Notas/café resumen.md";
    const linuxDoc = "/home/josé/documentos técnicos/guía práctica.md";

    expect(dirname(winDoc)).toBe("C:\\Users\\José Ángel\\Mis Notas");
    expect(joinPath(dirname(winDoc), "assets", "foto á.png")).toBe(
      "C:\\Users\\José Ángel\\Mis Notas\\assets\\foto á.png",
    );
    expect(relativeToFolder("C:\\Users\\José Ángel\\Mis Notas", winDoc)).toBe("café resumen.md");
    expect(normalizePathKey("c:/users/josé ángel/mis notas/café resumen.md")).toBe(
      normalizePathKey(winDoc),
    );

    expect(resolveAssetPath(winDoc, "assets/captura%20%C3%A1.png")).toBe(
      "C:\\Users\\José Ángel\\Mis Notas\\assets\\captura á.png",
    );
    expect(resolveAssetPath(macDoc, "<assets/captura á.png>")).toBe(
      "/Users/José Ángel/Mis Notas/assets/captura á.png",
    );
    expect(resolveImageSource(linuxDoc, "assets/diagrama ñ.png", CONVERT)).toMatchObject({
      kind: "local",
      path: "/home/josé/documentos técnicos/assets/diagrama ñ.png",
    });
  });

  it("cuenta palabras con espacios Unicode, tabuladores y saltos mixtos", () => {
    expect(countWords("uno")).toBe(1);
    expect(countWords("  uno\tdos\r\ntres\u00A0cuatro  ")).toBe(4);
  });
});
