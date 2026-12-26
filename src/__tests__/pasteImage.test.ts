import { describe, expect, it, vi } from "vitest";
import { setDocumentPathEffect } from "../editor/documentInfo";
import {
  extractImageFiles,
  imageMarkdown,
  pasteImageFiles,
  type ImageFile,
  type ImagePasteDeps,
} from "../editor/livePreview/pasteImage";
import { t } from "../i18n";
import { stateWithCursor } from "./editorHelpers";

const DOC_PATH = "C:\\notas\\doc.md";
const SAVED = {
  fileName: "imagen-20260102-030405.png",
  relativePath: "assets/imagen-20260102-030405.png",
  path: "C:\\notas\\assets\\imagen-20260102-030405.png",
};

function fakeImage(bytes = [0x89, 0x50, 0x4e, 0x47], type = "image/png"): ImageFile {
  return { type, arrayBuffer: async () => new Uint8Array(bytes).buffer };
}

function fakeDeps(overrides: Partial<ImagePasteDeps> = {}): ImagePasteDeps {
  return {
    saveImage: vi.fn(async () => SAVED),
    showMessage: vi.fn(async () => undefined),
    ...overrides,
  };
}

/** Ejecuta el pegado y devuelve el estado resultante. */
async function paste(state: ReturnType<typeof stateWithCursor>, files: ImageFile[], deps: ImagePasteDeps) {
  let result = state;
  const inserted = await pasteImageFiles(
    { state, dispatch: (transaction) => (result = transaction.state) },
    files,
    deps,
  );
  return { inserted, state: result };
}

function clipboardWith(items: unknown[], files: File[] = []): DataTransfer {
  return { items, files } as unknown as DataTransfer;
}

describe("extracción de imágenes del portapapeles", () => {
  it("toma los archivos de imagen de items", () => {
    const png = new File(["abc"], "a.png", { type: "image/png" });
    const txt = new File(["abc"], "a.txt", { type: "text/plain" });

    const files = extractImageFiles(
      clipboardWith([
        { kind: "string", type: "text/plain" },
        { kind: "file", type: "text/plain", getAsFile: () => txt },
        { kind: "file", type: "image/png", getAsFile: () => png },
      ]),
    );

    expect(files).toEqual([png]);
  });

  it("recurre a files si no hay items de imagen", () => {
    const jpg = new File(["abc"], "a.jpg", { type: "image/jpeg" });

    expect(extractImageFiles(clipboardWith([], [jpg]))).toEqual([jpg]);
    expect(extractImageFiles(null)).toEqual([]);
  });
});

describe("inserción de imágenes pegadas", () => {
  it("genera Markdown con un texto alternativo seguro", () => {
    expect(imageMarkdown("Mi logo", "assets/logo.png")).toBe("![Mi logo](assets/logo.png)");
    expect(imageMarkdown("[a]", "assets/logo.png")).toBe("![a](assets/logo.png)");
    expect(imageMarkdown("   ", "assets/logo.png")).toBe(`![${t("editor.image.alt")}](assets/logo.png)`);
  });

  it("avisa en español si el documento aún no está guardado", async () => {
    const state = stateWithCursor("hola", 4);
    const deps = fakeDeps();

    const result = await paste(state, [fakeImage()], deps);

    expect(result.inserted).toBe(false);
    expect(result.state.doc.toString()).toBe("hola");
    expect(deps.showMessage).toHaveBeenCalledWith(t("editor.pasteImage.unsaved"));
    expect(deps.saveImage).not.toHaveBeenCalled();
  });

  it("guarda la imagen y inserta el enlace relativo", async () => {
    const state = stateWithCursor("hola", 4).update({ effects: setDocumentPathEffect.of(DOC_PATH) }).state;
    const deps = fakeDeps();

    const result = await paste(state, [fakeImage([1, 2, 3, 4])], deps);

    expect(result.inserted).toBe(true);
    expect(deps.saveImage).toHaveBeenCalledWith(DOC_PATH, new Uint8Array([1, 2, 3, 4]));
    expect(result.state.doc.toString()).toBe(`hola![${t("editor.image.alt")}](${SAVED.relativePath})`);
    expect(result.state.selection.main.from).toBe(result.state.doc.length);
  });

  it("usa el texto seleccionado como texto alternativo", async () => {
    const state = stateWithCursor("ver logo aqui", { anchor: 4, head: 8 }).update({
      effects: setDocumentPathEffect.of(DOC_PATH),
    }).state;

    const result = await paste(state, [fakeImage()], fakeDeps());

    expect(result.state.doc.toString()).toBe(`ver ![logo](${SAVED.relativePath}) aqui`);
  });

  it("inserta varias imágenes separadas por líneas en blanco", async () => {
    const state = stateWithCursor("x", 1).update({ effects: setDocumentPathEffect.of(DOC_PATH) }).state;
    const deps = fakeDeps();

    const result = await paste(state, [fakeImage(), fakeImage([9, 9], "image/jpeg")], deps);

    expect(deps.saveImage).toHaveBeenCalledTimes(2);
    expect(result.state.doc.toString()).toBe(
      `x![${t("editor.image.alt")}](${SAVED.relativePath})\n\n![${t("editor.image.alt")}](${SAVED.relativePath})`,
    );
  });

  it("avisa del error sin insertar nada si el guardado falla", async () => {
    const state = stateWithCursor("hola", 4).update({ effects: setDocumentPathEffect.of(DOC_PATH) }).state;
    const deps = fakeDeps({
      saveImage: vi.fn(async () => {
        throw new Error("Formato de imagen no admitido");
      }),
    });

    const result = await paste(state, [fakeImage()], deps);

    expect(result.inserted).toBe(false);
    expect(result.state.doc.toString()).toBe("hola");
    expect(deps.showMessage).toHaveBeenCalledWith(
      `${t("editor.pasteImage.error")} Formato de imagen no admitido`,
    );
  });

  it("no hace nada sin archivos", async () => {
    const deps = fakeDeps();

    expect(await pasteImageFiles({ state: stateWithCursor("hola", 0) }, [], deps)).toBe(false);
  });
});
