import { describe, expect, it } from "vitest";
import { setDocumentPathEffect } from "../editor/documentInfo";
import {
  computeImagePreview,
  imageSourceConverter,
  imagesField,
  parseImageSyntax,
  resolveImageSource,
} from "../editor/livePreview/images";
import { t } from "../i18n";
import { decorationEntries, stateWithCursor, withCursor } from "./editorHelpers";

const CONVERT = (path: string) => `asset:${path}`;
const DOC_PATH = "C:\\Users\\Ana María\\Notas\\doc.md";

const imageDoc = () => "![](https://ejemplo.com/a.png) y ![alt](assets/logo.png)\n\nfin";

function stateWithPath(content: string, path: string | null, cursor?: number) {
  const base = stateWithCursor(
    content,
    cursor ?? content.length,
    imageSourceConverter.of(CONVERT),
  );
  return path === null ? base : base.update({ effects: setDocumentPathEffect.of(path) }).state;
}

describe("parseo de la sintaxis de imagen", () => {
  it("extrae alt y destino", () => {
    expect(parseImageSyntax("![alt](assets/logo.png)")).toEqual({
      alt: "alt",
      destination: "assets/logo.png",
    });
    expect(parseImageSyntax("![alt](<assets/my logo.png>)")).toEqual({
      alt: "alt",
      destination: "assets/my logo.png",
    });
    expect(parseImageSyntax('![alt](assets/logo.png "Un título")')).toEqual({
      alt: "alt",
      destination: "assets/logo.png",
    });
    expect(parseImageSyntax("![alt]()")).toEqual({ alt: "alt", destination: "" });
  });

  it("ignora lo que no es una imagen inline", () => {
    expect(parseImageSyntax("[alt](x.png)")).toBeNull();
    expect(parseImageSyntax("![alt][referencia]")).toBeNull();
    expect(parseImageSyntax("![alt](<sin cerrar)")).toBeNull();
  });
});

describe("resolución de rutas de imagen", () => {
  it("usa directamente las imágenes remotas https y data", () => {
    expect(resolveImageSource(null, "https://ejemplo.com/a.png", CONVERT)).toMatchObject({
      kind: "remote",
      src: "https://ejemplo.com/a.png",
    });
    expect(resolveImageSource(null, "data:image/png;base64,AAAA", CONVERT)).toMatchObject({
      kind: "remote",
      src: "data:image/png;base64,AAAA",
    });
  });

  it("rechaza esquemas no admitidos", () => {
    expect(resolveImageSource(null, "http://ejemplo.com/a.png", CONVERT)).toMatchObject({
      kind: "placeholder",
      reason: "unsupported",
    });
    expect(resolveImageSource(null, "javascript:alert(1)", CONVERT)).toMatchObject({
      kind: "placeholder",
      reason: "unsupported",
    });
    expect(resolveImageSource(null, "file:///C:/img.png", CONVERT)).toMatchObject({
      kind: "placeholder",
      reason: "unsupported",
    });
    expect(resolveImageSource(null, "   ", CONVERT)).toMatchObject({
      kind: "placeholder",
      reason: "empty",
    });
  });

  it("resuelve rutas relativas desde el documento (Windows, espacios y %20)", () => {
    expect(resolveImageSource(DOC_PATH, "assets/logo.png", CONVERT)).toEqual({
      kind: "local",
      src: "asset:C:\\Users\\Ana María\\Notas\\assets\\logo.png",
      alt: "",
      destination: "assets/logo.png",
      path: "C:\\Users\\Ana María\\Notas\\assets\\logo.png",
      reason: null,
    });

    expect(resolveImageSource(DOC_PATH, "assets/my%20logo.png", CONVERT).path).toBe(
      "C:\\Users\\Ana María\\Notas\\assets\\my logo.png",
    );
    expect(resolveImageSource(DOC_PATH, "..\\Imágenes\\foto 1.png", CONVERT).path).toBe(
      "C:\\Users\\Ana María\\Imágenes\\foto 1.png",
    );
  });

  it("resuelve rutas POSIX", () => {
    expect(
      resolveImageSource("/home/ana/notas/doc.md", "../img/foto.png", CONVERT).path,
    ).toBe("/home/ana/img/foto.png");
  });

  it("sin documento guardado solo resuelve rutas absolutas", () => {
    expect(resolveImageSource(null, "assets/logo.png", CONVERT)).toMatchObject({
      kind: "placeholder",
      reason: "no-document",
    });
    expect(resolveImageSource(null, "D:\\imgs\\foto.png", CONVERT)).toMatchObject({
      kind: "local",
      path: "D:\\imgs\\foto.png",
    });
  });

  it("muestra un marcador si el conversor no puede servir la ruta", () => {
    expect(resolveImageSource(DOC_PATH, "assets/logo.png", () => null)).toMatchObject({
      kind: "placeholder",
      reason: "invalid-path",
      path: "C:\\Users\\Ana María\\Notas\\assets\\logo.png",
    });
  });
});

describe("previsualización de imágenes en el documento", () => {
  it("resuelve todas las imágenes mientras la selección no las toque", () => {
    const doc = imageDoc();
    const previews = computeImagePreview(stateWithPath(doc, DOC_PATH), [{ from: 0, to: doc.length }], CONVERT);

    expect(previews.map((preview) => [preview.from, preview.to, preview.source.kind])).toEqual([
      [0, 30, "remote"],
      [33, 56, "local"],
    ]);
    expect(previews[1]?.source).toMatchObject({ alt: "alt", path: "C:\\Users\\Ana María\\Notas\\assets\\logo.png" });
  });

  it("revela la fuente de la imagen que toca el cursor", () => {
    const doc = imageDoc();
    const state = stateWithPath(doc, DOC_PATH, 10);

    expect(computeImagePreview(state, [{ from: 0, to: doc.length }], CONVERT).map((preview) => preview.from)).toEqual([
      33,
    ]);
  });

  it("no sustituye imágenes dentro de una tabla renderizada", () => {
    const state = stateWithPath("| ![a](https://ejemplo.com/x.png) |\n| --- |\n\nfin", DOC_PATH);

    expect(computeImagePreview(state, [{ from: 0, to: state.doc.length }], CONVERT)).toEqual([]);
  });

  it("el StateField crea imágenes o marcadores según el origen", () => {
    const doc = imageDoc();
    const state = stateWithPath(doc, DOC_PATH);
    const entries = decorationEntries(state.field(imagesField), doc.length);

    expect(entries).toHaveLength(2);
    const image = entries[0]?.value.spec.widget?.toDOM() as HTMLImageElement;
    expect(image.tagName).toBe("IMG");
    expect(image.className).toBe("cm-lp-image");
    expect(image.getAttribute("src")).toBe("https://ejemplo.com/a.png");

    const local = entries[1]?.value.spec.widget?.toDOM() as HTMLImageElement;
    expect(local.getAttribute("src")).toBe("asset:C:\\Users\\Ana María\\Notas\\assets\\logo.png");
    expect(local.alt).toBe("alt");
  });

  it("muestra un marcador discreto si el archivo no existe", () => {
    const doc = imageDoc();
    const state = stateWithPath(doc, DOC_PATH);
    const [entry] = decorationEntries(state.field(imagesField), doc.length);
    const image = entry?.value.spec.widget?.toDOM() as HTMLImageElement;
    const container = document.createElement("div");
    container.append(image);

    image.dispatchEvent(new Event("error"));

    const placeholder = container.querySelector(".cm-lp-image-placeholder");
    expect(placeholder).not.toBeNull();
    expect(placeholder?.getAttribute("title")).toContain(t("editor.image.unavailable"));
  });

  it("muestra un marcador con explicación cuando no hay documento guardado", () => {
    const doc = "![alt](assets/logo.png)\n\nfin";
    const state = stateWithPath(doc, null);
    const [entry] = decorationEntries(state.field(imagesField), doc.length);
    const placeholder = entry?.value.spec.widget?.toDOM();

    expect(placeholder?.className).toBe("cm-lp-image-placeholder");
    expect(placeholder?.getAttribute("title")).toContain(t("editor.image.noDocument"));
    expect(placeholder?.textContent).toContain("alt");

    // Al fijar la ruta del documento la imagen pasa a previsualizarse.
    const withPath = withCursor(state, doc.length).update({ effects: setDocumentPathEffect.of(DOC_PATH) }).state;
    const [resolved] = decorationEntries(withPath.field(imagesField), doc.length);
    expect(resolved?.value.spec.widget?.toDOM().tagName).toBe("IMG");
  });

  it("no decora imágenes dentro de una tabla renderizada", () => {
    const doc = "| ![a](https://ejemplo.com/x.png) |\n| --- |\n\nfin";
    const state = stateWithPath(doc, DOC_PATH);

    expect(state.field(imagesField).size).toBe(0);
  });
});
