import { describe, expect, it, vi } from "vitest";
import { createEditor } from "../editor/createEditor";
import { SAMPLE_DOCUMENT } from "../editor/sampleDocument";

describe("createEditor", () => {
  it("monta la vista, conserva el texto y permite alternar el modo", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const onModeChange = vi.fn();

    const editor = createEditor({
      parent,
      initialContent: "# Título\r\n\r\ntexto",
      onModeChange,
    });

    expect(parent.querySelector(".cm-editor")).not.toBeNull();
    expect(editor.getText()).toBe("# Título\r\n\r\ntexto");
    expect(editor.getMode()).toBe("live");

    expect(editor.toggleMode()).toBe("source");
    expect(editor.getMode()).toBe("source");
    expect(onModeChange).toHaveBeenLastCalledWith("source");

    expect(editor.toggleMode()).toBe("live");
    expect(onModeChange).toHaveBeenLastCalledWith("live");

    // Volver a fijar el modo actual no dispara cambios.
    editor.setMode("live");
    expect(onModeChange).toHaveBeenCalledTimes(2);

    editor.destroy();
    expect(parent.querySelector(".cm-editor")).toBeNull();
    parent.remove();
  });

  it("reemplaza el documento conservando los saltos de línea", () => {
    const parent = document.createElement("div");
    const editor = createEditor({ parent, initialContent: "uno\ndos" });

    editor.setText("nuevo\r\ntexto\r\n");
    expect(editor.getText()).toBe("nuevo\r\ntexto\r\n");
    expect(editor.getMode()).toBe("live");

    editor.view.dispatch({ changes: { from: 5, insert: "!" } });
    expect(editor.getText()).toBe("nuevo!\r\ntexto\r\n");

    editor.destroy();
  });

  it("notifica los cambios del documento", () => {
    const parent = document.createElement("div");
    const onChange = vi.fn();
    const editor = createEditor({ parent, initialContent: "hola", onChange });

    editor.view.dispatch({ changes: { from: 4, insert: "!" } });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(editor.getText()).toBe("hola!");

    editor.destroy();
  });

  it("recorre el documento de ejemplo y alterna de modo sin errores", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const editor = createEditor({ parent, initialContent: SAMPLE_DOCUMENT });

    for (let pos = 0; pos <= editor.view.state.doc.length; pos += 5) {
      editor.view.dispatch({ selection: { anchor: pos } });
    }
    editor.toggleMode();
    editor.toggleMode();

    expect(editor.getText()).toBe(SAMPLE_DOCUMENT);

    editor.destroy();
    parent.remove();
  });

  it("renderiza la tabla como widget y revela la fuente al entrar con el cursor", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const doc = "intro\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nfin";
    const editor = createEditor({ parent, initialContent: doc, documentPath: null });
    const view = editor.view;

    // Con el cursor al final la tabla está inactiva: se muestra el widget.
    expect(parent.querySelector("table.cm-lp-table")).not.toBeNull();
    expect(parent.textContent).toContain("intro");

    const tableStart = doc.indexOf("| a |");
    view.dispatch({ selection: { anchor: tableStart } });
    expect(parent.querySelector("table.cm-lp-table")).toBeNull();
    expect(parent.textContent).toContain("| --- | --- |");

    editor.destroy();
    parent.remove();
  });

  it("expone y actualiza la ruta del documento", () => {
    const parent = document.createElement("div");
    const editor = createEditor({ parent, initialContent: "hola" });

    expect(editor.getDocumentPath()).toBeNull();
    editor.setDocumentPath("C:\\notas\\doc.md");
    expect(editor.getDocumentPath()).toBe("C:\\notas\\doc.md");

    // La ruta se conserva al reemplazar el documento.
    editor.setText("otro");
    expect(editor.getDocumentPath()).toBe("C:\\notas\\doc.md");

    editor.destroy();
  });

  it("previsualiza imágenes locales con la ruta del documento y muestra marcadores sin ella", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const doc = "![alt](assets/logo.png)\n\nfin";

    const withoutPath = createEditor({ parent, initialContent: doc });
    // El cursor inicial está en 0 (toca la imagen): se aparta para ver el widget.
    withoutPath.view.dispatch({ selection: { anchor: doc.length } });
    expect(withoutPath.view.dom.querySelector(".cm-lp-image-placeholder")).not.toBeNull();
    withoutPath.destroy();

    const withPath = createEditor({
      parent,
      initialContent: doc,
      documentPath: "C:\\notas\\doc.md",
      livePreview: { convertFileSrc: (path) => `asset:${path}` },
    });
    withPath.view.dispatch({ selection: { anchor: doc.length } });
    const image = withPath.view.dom.querySelector("img.cm-lp-image");
    expect(image?.getAttribute("src")).toBe("asset:C:\\notas\\assets\\logo.png");
    expect(image?.getAttribute("alt")).toBe("alt");

    // Al entrar con el cursor se revela el texto fuente.
    withPath.view.dispatch({ selection: { anchor: 3 } });
    expect(withPath.view.dom.querySelector("img.cm-lp-image")).toBeNull();
    expect(withPath.view.dom.textContent).toContain("![alt](assets/logo.png)");

    withPath.destroy();
    parent.remove();
  });

  it("abre el panel de búsqueda/reemplazo con etiquetas en español y salta a una posición", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const editor = createEditor({
      parent,
      initialContent: "# Inicio\n\nTexto buscable\n\n## Sección",
    });

    editor.openSearch();
    const panel = parent.querySelector(".cm-search");
    expect(panel).not.toBeNull();
    expect(panel?.querySelector("input[name='search']")?.getAttribute("placeholder")).toBe(
      "Buscar",
    );
    expect(panel?.querySelector("input[name='replace']")?.getAttribute("placeholder")).toBe(
      "Reemplazar",
    );
    expect(panel?.textContent).toContain("reemplazar todo");

    editor.openReplace();
    expect(document.activeElement).toBe(panel?.querySelector("input[name='replace']"));

    const targetPos = editor.view.state.doc.toString().indexOf("## Sección");
    editor.scrollToPosition(targetPos);
    expect(editor.view.state.selection.main.head).toBe(targetPos);

    editor.destroy();
    parent.remove();
  });
});
