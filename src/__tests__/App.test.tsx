import { EditorView } from "@codemirror/view";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { t } from "../i18n";
import * as tauri from "../lib/tauri";
import { DEFAULT_SETTINGS, type Settings } from "../types/editor";

vi.mock("../lib/tauri", async () => {
  const actual = await vi.importActual<typeof import("../lib/tauri")>("../lib/tauri");
  return {
    ...actual,
    isTauriRuntime: vi.fn(() => false),
    loadSettings: vi.fn(),
    saveSettings: vi.fn(),
    readFile: vi.fn(),
    saveFile: vi.fn(),
    listFolderTree: vi.fn(),
    createFile: vi.fn(),
    createFolder: vi.fn(),
    addRecentFile: vi.fn(),
    addRecentFolder: vi.fn(),
    setHasUnsavedChanges: vi.fn(),
    onCloseRequested: vi.fn(),
    openMarkdownFileDialog: vi.fn(),
    openFolderDialog: vi.fn(),
    openImageFileDialog: vi.fn(),
    importImage: vi.fn(),
    saveMarkdownFileDialog: vi.fn(),
    confirmUnsavedChangesNative: vi.fn(),
    showMessage: vi.fn(),
  };
});

function getEditorView(): EditorView {
  const cmElement = screen
    .getByTestId("editor-host")
    .querySelector<HTMLElement>(".cm-editor");
  const view = cmElement ? EditorView.findFromDOM(cmElement) : null;
  if (!view) {
    throw new Error("No se encontró la instancia EditorView de CodeMirror");
  }
  return view;
}

describe("App (Fase 5 — experiencia de escritorio)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.documentElement.removeAttribute("data-theme");
    vi.mocked(tauri.loadSettings).mockResolvedValue(DEFAULT_SETTINGS);
    vi.mocked(tauri.saveSettings).mockImplementation(async (s: Settings) => s);
    vi.mocked(tauri.setHasUnsavedChanges).mockResolvedValue(undefined);
    vi.mocked(tauri.onCloseRequested).mockResolvedValue(() => undefined);
    vi.mocked(tauri.confirmUnsavedChangesNative).mockResolvedValue(null);
    vi.mocked(tauri.addRecentFile).mockImplementation(async (path: string) => ({
      ...DEFAULT_SETTINGS,
      recentFiles: [path],
    }));
    vi.mocked(tauri.addRecentFolder).mockImplementation(async (path: string) => ({
      ...DEFAULT_SETTINGS,
      recentFolders: [path],
    }));
  });

  it("renderiza la barra de formato WYSIWYG por defecto, permite ocultarla y carga ajustes iniciales", async () => {
    render(<App />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t("app.name"));
    expect(screen.getByTestId("document-title").textContent).toBe(t("document.untitled"));
    expect(screen.getByTestId("editor-host").querySelector(".cm-editor")).not.toBeNull();

    // La barra de formato WYSIWYG está visible por defecto y se puede ocultar.
    expect(screen.queryByText("Fase 3 · Editor")).toBeNull();
    expect(screen.getByRole("toolbar", { name: t("toolbar.ariaLabel") })).toBeTruthy();
    expect(screen.queryByRole("toolbar", { name: t("floatingMenu.ariaLabel") })).toBeNull();

    await waitFor(() => {
      expect(tauri.loadSettings).toHaveBeenCalledTimes(1);
    });
    expect(document.documentElement.style.getPropertyValue("--editor-font-size")).toBe("16px");
    expect(document.documentElement.style.getPropertyValue("--editor-line-width")).toBe("720px");

    fireEvent.click(screen.getByRole("button", { name: t("header.toggleToolbar") }));
    expect(screen.queryByRole("toolbar", { name: t("toolbar.ariaLabel") })).toBeNull();
  });

  it("alterna Live Preview y código fuente desde la barra de estado", async () => {
    render(<App />);
    await waitFor(() => {
      expect(tauri.loadSettings).toHaveBeenCalledTimes(1);
    });

    const button = screen.getByRole("button", { name: t("editor.toggleMode") });
    expect(button.textContent).toContain(t("editor.modeLive"));

    fireEvent.click(button);
    expect(button.textContent).toContain(t("editor.modeSource"));

    fireEvent.click(button);
    expect(button.textContent).toContain(t("editor.modeLive"));
  });

  it("aplica tema, tipografía, medidas y barra de estado en caliente desde Ajustes", async () => {
    render(<App />);
    await waitFor(() => {
      expect(tauri.loadSettings).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole("button", { name: t("header.settings") }));
    expect(screen.getByRole("dialog", { name: t("settings.title") })).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: t("settings.themeDark") }));
    expect(document.documentElement.dataset.theme).toBe("dark");

    fireEvent.click(screen.getByRole("radio", { name: t("settings.fontMono") }));
    expect(document.documentElement.style.getPropertyValue("--editor-font-family")).toBe(
      "var(--font-mono)",
    );

    fireEvent.change(screen.getByLabelText(t("settings.fontSizeLabel")), {
      target: { value: "20" },
    });
    expect(document.documentElement.style.getPropertyValue("--editor-font-size")).toBe("20px");

    fireEvent.change(screen.getByLabelText(t("settings.lineWidthLabel")), {
      target: { value: "880" },
    });
    expect(document.documentElement.style.getPropertyValue("--editor-line-width")).toBe("880px");

    // Ocultar la barra de estado.
    fireEvent.click(screen.getByRole("checkbox", { name: t("settings.showStatusBarLabel") }));
    expect(screen.queryByRole("contentinfo", { name: t("statusBar.ariaLabel") })).toBeNull();

    // Volver al tema del sistema quita `data-theme`.
    fireEvent.click(screen.getByRole("radio", { name: t("settings.themeSystem") }));
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);

    await waitFor(() => {
      expect(tauri.saveSettings).toHaveBeenCalled();
    });
  });

  it("abre archivo conservando CRLF, detecta cambios y guarda con fidelidad", async () => {
    vi.mocked(tauri.openMarkdownFileDialog).mockResolvedValue("C:\\notas\\prueba.md");
    vi.mocked(tauri.readFile).mockResolvedValue("# Hola\r\n\r\nCuerpo");
    vi.mocked(tauri.saveFile).mockResolvedValue(undefined);

    render(<App />);

    // Abrir archivo con atajo Ctrl+O.
    fireEvent.keyDown(window, { ctrlKey: true, key: "o" });

    await waitFor(() => {
      expect(screen.getByTestId("document-title").textContent).toBe("prueba.md");
    });
    expect(tauri.addRecentFile).toHaveBeenCalledWith("C:\\notas\\prueba.md");

    // Editar dentro del editor y comprobar que se marca sucio (`•`) y sincroniza Rust.
    const view = getEditorView();
    act(() => {
      view.dispatch({ changes: { from: view.state.doc.length, insert: "!" } });
    });

    await waitFor(() => {
      expect(tauri.setHasUnsavedChanges).toHaveBeenLastCalledWith(true);
    });
    expect(screen.getAllByLabelText(t("document.unsavedIndicator")).length).toBeGreaterThan(0);

    // Guardar debe enviar los saltos CRLF originales intactos.
    fireEvent.keyDown(window, { ctrlKey: true, key: "s" });

    await waitFor(() => {
      expect(tauri.saveFile).toHaveBeenCalledWith("C:\\notas\\prueba.md", "# Hola\r\n\r\nCuerpo!");
      expect(tauri.setHasUnsavedChanges).toHaveBeenLastCalledWith(false);
    });

    // Abrir barra lateral con Ctrl+Shift+B y comprobar el esquema.
    fireEvent.keyDown(window, { ctrlKey: true, shiftKey: true, key: "B" });
    fireEvent.click(screen.getByRole("tab", { name: t("sidebar.tabOutline") }));
    expect(screen.getByRole("button", { name: "Hola" })).toBeTruthy();
  });

  it("abre carpeta, busca en Quick Open (Ctrl+P) y confirma cambios al crear nuevo documento", async () => {
    vi.mocked(tauri.openFolderDialog).mockResolvedValue("C:\\notas");
    vi.mocked(tauri.listFolderTree).mockResolvedValue([
      { name: "guía.md", path: "C:\\notas\\guía.md", isDirectory: false },
    ]);
    vi.mocked(tauri.readFile).mockResolvedValue("# Guía\n\nTexto");

    render(<App />);

    // Abrir carpeta con Ctrl+Shift+O.
    fireEvent.keyDown(window, { ctrlKey: true, shiftKey: true, key: "O" });
    await waitFor(() => {
      expect(tauri.listFolderTree).toHaveBeenCalledWith("C:\\notas");
    });

    // Abrir Quick Open con Ctrl+P y abrir `guía.md` con Enter.
    fireEvent.keyDown(window, { ctrlKey: true, key: "p" });
    const searchInput = screen.getByPlaceholderText(t("quickOpen.placeholder"));
    fireEvent.change(searchInput, { target: { value: "guia" } });
    fireEvent.keyDown(searchInput, { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByTestId("document-title").textContent).toBe("guía.md");
    });

    // Modificar el documento y pulsar Ctrl+N: aparece el diálogo Guardar/Descartar/Cancelar.
    const view = getEditorView();
    act(() => {
      view.dispatch({ changes: { from: view.state.doc.length, insert: " extra" } });
    });

    fireEvent.keyDown(window, { ctrlKey: true, key: "n" });
    const alertDialog = await screen.findByRole("alertdialog");
    expect(alertDialog).toBeTruthy();

    // Cancelar conserva el documento actual.
    fireEvent.click(screen.getByRole("button", { name: t("unsavedDialog.cancel") }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(screen.getByTestId("document-title").textContent).toBe("guía.md");

    // Descartar crea un nuevo documento vacío y limpio.
    fireEvent.keyDown(window, { ctrlKey: true, key: "n" });
    await screen.findByRole("alertdialog");
    fireEvent.click(screen.getByRole("button", { name: t("unsavedDialog.discard") }));

    await waitFor(() => {
      expect(screen.getByTestId("document-title").textContent).toBe(t("document.untitled"));
    });
    expect(getEditorView().state.doc.toString()).toBe("");
  });

  it("intercepta el cierre de ventana cuando hay cambios sin guardar", async () => {
    let closeHandler: (() => boolean | Promise<boolean>) | undefined;
    vi.mocked(tauri.onCloseRequested).mockImplementation(async (handler) => {
      closeHandler = handler;
      return () => undefined;
    });
    vi.mocked(tauri.openMarkdownFileDialog).mockResolvedValue("C:\\notas\\doc.md");
    vi.mocked(tauri.readFile).mockResolvedValue("# Título\n");
    vi.mocked(tauri.saveFile).mockResolvedValue(undefined);

    render(<App />);

    await waitFor(() => {
      expect(closeHandler).toBeDefined();
    });

    // Sin cambios, permite cerrar directamente sin diálogo.
    expect(await closeHandler!()).toBe(true);
    expect(tauri.confirmUnsavedChangesNative).not.toHaveBeenCalled();

    // Abrir archivo y modificarlo.
    fireEvent.keyDown(window, { ctrlKey: true, key: "o" });
    await waitFor(() => {
      expect(screen.getByTestId("document-title").textContent).toBe("doc.md");
    });

    const view = getEditorView();
    act(() => {
      view.dispatch({ changes: { from: view.state.doc.length, insert: "cambio" } });
    });

    // Si el usuario elige Cancelar en el diálogo nativo, el cierre se bloquea.
    vi.mocked(tauri.confirmUnsavedChangesNative).mockResolvedValueOnce("cancel");
    let allowedAfterCancel = true;
    await act(async () => {
      allowedAfterCancel = await closeHandler!();
    });
    expect(allowedAfterCancel).toBe(false);

    // Si el usuario elige Guardar, guarda el archivo y permite cerrar.
    vi.mocked(tauri.confirmUnsavedChangesNative).mockResolvedValueOnce("save");
    let allowedAfterSave = false;
    await act(async () => {
      allowedAfterSave = await closeHandler!();
    });
    expect(allowedAfterSave).toBe(true);
    expect(tauri.saveFile).toHaveBeenCalledWith("C:\\notas\\doc.md", "# Título\ncambio");
  });

  it("inserta imágenes desde la barra WYSIWYG avisando si el archivo no está guardado y copiando a assets/ cuando sí lo está", async () => {
    vi.mocked(tauri.openMarkdownFileDialog).mockResolvedValue("C:\\notas\\doc.md");
    vi.mocked(tauri.readFile).mockResolvedValue("# Notas\n");
    vi.mocked(tauri.openImageFileDialog).mockResolvedValue("C:\\fotos\\captura.png");
    vi.mocked(tauri.importImage).mockResolvedValue({
      fileName: "imagen-20261226-153000.png",
      relativePath: "assets/imagen-20261226-153000.png",
      path: "C:\\notas\\assets\\imagen-20261226-153000.png",
    });

    render(<App />);

    // Sin documento guardado, avisa y no abre diálogo de imagen.
    fireEvent.click(screen.getByRole("button", { name: t("toolbar.insertImage") }));
    await waitFor(() => {
      expect(tauri.showMessage).toHaveBeenCalledWith(t("toolbar.insertImageUnsaved"));
    });
    expect(tauri.openImageFileDialog).not.toHaveBeenCalled();

    // Con documento guardado, importa la imagen a assets/ e inserta el Markdown.
    fireEvent.keyDown(window, { ctrlKey: true, key: "o" });
    await waitFor(() => {
      expect(screen.getByTestId("document-title").textContent).toBe("doc.md");
    });

    fireEvent.click(screen.getByRole("button", { name: t("toolbar.insertImage") }));
    await waitFor(() => {
      expect(tauri.importImage).toHaveBeenCalledWith("C:\\notas\\doc.md", "C:\\fotos\\captura.png");
    });
    expect(getEditorView().state.doc.toString()).toContain(
      "![imagen](assets/imagen-20261226-153000.png)",
    );
  });
});
