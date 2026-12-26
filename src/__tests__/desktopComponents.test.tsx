import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FloatingFormatMenu } from "../components/FloatingFormatMenu";
import { FormattingToolbar } from "../components/FormattingToolbar";
import { QuickOpenModal } from "../components/QuickOpenModal";
import { SettingsModal } from "../components/SettingsModal";
import { Sidebar } from "../components/Sidebar";
import { StatusBar, countWords } from "../components/StatusBar";
import { createEditor } from "../editor/createEditor";
import { t } from "../i18n";
import { buildQuickOpenItems } from "../lib/quickOpen";
import { DEFAULT_SETTINGS, type FileNode, type OutlineItem } from "../types/editor";

describe("FloatingFormatMenu", () => {
  it("solo se muestra cuando hay texto seleccionado y aplica comandos de formato", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const editor = createEditor({ parent, initialContent: "hola mundo" });

    // Sin selección no se muestra.
    const { rerender } = render(
      <FloatingFormatMenu view={editor.view} selectionVersion={0} />,
    );
    expect(screen.queryByRole("toolbar", { name: t("floatingMenu.ariaLabel") })).toBeNull();

    // Seleccionar "mundo" (índices 5..10).
    editor.view.dispatch({ selection: { anchor: 5, head: 10 } });
    rerender(<FloatingFormatMenu view={editor.view} selectionVersion={1} />);

    expect(screen.getByRole("toolbar", { name: t("floatingMenu.ariaLabel") })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: t("editor.formatBold") }));
    expect(editor.getText()).toBe("hola **mundo**");

    fireEvent.click(screen.getByRole("button", { name: t("floatingMenu.heading2") }));
    expect(editor.getText()).toBe("## hola **mundo**");

    // Al colapsar la selección desaparece.
    editor.view.dispatch({ selection: { anchor: 0 } });
    rerender(<FloatingFormatMenu view={editor.view} selectionVersion={2} />);
    expect(screen.queryByRole("toolbar", { name: t("floatingMenu.ariaLabel") })).toBeNull();

    editor.destroy();
    parent.remove();
  });
});

describe("FormattingToolbar", () => {
  it("aplica títulos, estilos, listas, tabla desde la rejilla e invoca insertar imagen", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const editor = createEditor({ parent, initialContent: "Hola" });
    const onInsertImage = vi.fn();

    const { rerender } = render(
      <FormattingToolbar
        visible={true}
        view={editor.view}
        selectionVersion={0}
        onInsertImage={onInsertImage}
      />,
    );

    expect(screen.getByRole("toolbar", { name: t("toolbar.ariaLabel") })).toBeTruthy();

    // Cambiar a Título 2 desde el selector.
    const blockSelect = screen.getByLabelText(t("toolbar.blockStyle")) as HTMLSelectElement;
    fireEvent.change(blockSelect, { target: { value: "2" } });
    expect(editor.getText()).toBe("## Hola");

    // Volver a párrafo y convertir a lista de tareas.
    rerender(
      <FormattingToolbar
        visible={true}
        view={editor.view}
        selectionVersion={1}
        onInsertImage={onInsertImage}
      />,
    );
    expect(blockSelect.value).toBe("2");

    fireEvent.change(blockSelect, { target: { value: "0" } });
    expect(editor.getText()).toBe("Hola");

    fireEvent.click(screen.getByRole("button", { name: t("toolbar.taskList") }));
    expect(editor.getText()).toBe("- [ ] Hola");

    // Fuera de una tabla los botones de alineación están deshabilitados.
    const alignCenterBtn = screen.getByRole("button", {
      name: t("toolbar.alignCenter"),
    }) as HTMLButtonElement;
    expect(alignCenterBtn.disabled).toBe(true);

    // Abrir selector de tabla y elegir 2 × 3.
    fireEvent.click(screen.getByRole("button", { name: t("toolbar.insertTable") }));
    expect(screen.getByRole("dialog", { name: t("toolbar.tablePickerLabel") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "2 × 3" }));
    expect(editor.getText()).toContain("| Columna 1 | Columna 2 | Columna 3 |");

    // Al estar el cursor dentro de la tabla recién insertada, los botones de alineación se habilitan.
    rerender(
      <FormattingToolbar
        visible={true}
        view={editor.view}
        selectionVersion={2}
        onInsertImage={onInsertImage}
      />,
    );
    expect(alignCenterBtn.disabled).toBe(false);
    fireEvent.click(alignCenterBtn);
    expect(editor.getText()).toContain("| :---: | --- | --- |");

    // Botón de insertar imagen.
    fireEvent.click(screen.getByRole("button", { name: t("toolbar.insertImage") }));
    expect(onInsertImage).toHaveBeenCalledTimes(1);

    // Oculta cuando `visible` es false.
    rerender(
      <FormattingToolbar
        visible={false}
        view={editor.view}
        selectionVersion={3}
        onInsertImage={onInsertImage}
      />,
    );
    expect(screen.queryByRole("toolbar", { name: t("toolbar.ariaLabel") })).toBeNull();

    editor.destroy();
    parent.remove();
  });
});

describe("Sidebar (FileTree + OutlinePanel)", () => {
  const tree: FileNode[] = [
    {
      name: "docs",
      path: "C:\\proyecto\\docs",
      isDirectory: true,
      children: [
        { name: "guia.md", path: "C:\\proyecto\\docs\\guia.md", isDirectory: false },
      ],
    },
    { name: "inicio.md", path: "C:\\proyecto\\inicio.md", isDirectory: false },
  ];

  const outline: OutlineItem[] = [
    { level: 1, text: "Título", from: 0, to: 8 },
    { level: 2, text: "Detalles", from: 10, to: 21 },
  ];

  it("no se renderiza cuando está colapsada", () => {
    render(
      <Sidebar
        isOpen={false}
        activeTab="files"
        onTabChange={vi.fn()}
        folderPath="C:\\proyecto"
        nodes={tree}
        activeFilePath={null}
        onOpenFolder={vi.fn()}
        onSelectFile={vi.fn()}
        onCreateFile={vi.fn().mockResolvedValue(null)}
        onCreateFolder={vi.fn().mockResolvedValue(null)}
        outlineItems={outline}
        activeOutlineIndex={0}
        onSelectOutlineItem={vi.fn()}
      />,
    );
    expect(screen.queryByRole("complementary", { name: t("sidebar.ariaLabel") })).toBeNull();
  });

  it("expande carpetas, resalta archivo activo, permite crear archivos y navegar el esquema", async () => {
    const onSelectFile = vi.fn();
    const onCreateFile = vi.fn().mockResolvedValue(null);
    const onSelectOutlineItem = vi.fn();
    const onTabChange = vi.fn();

    const { rerender } = render(
      <Sidebar
        isOpen={true}
        activeTab="files"
        onTabChange={onTabChange}
        folderPath={"C:\\proyecto"}
        nodes={tree}
        activeFilePath={"C:\\proyecto\\inicio.md"}
        onOpenFolder={vi.fn()}
        onSelectFile={onSelectFile}
        onCreateFile={onCreateFile}
        onCreateFolder={vi.fn().mockResolvedValue(null)}
        outlineItems={outline}
        activeOutlineIndex={1}
        onSelectOutlineItem={onSelectOutlineItem}
      />,
    );

    // Archivo activo resaltado.
    const activeButton = screen.getByRole("button", { name: "inicio.md" });
    expect(activeButton.getAttribute("aria-current")).toBe("page");

    // Expandir carpeta `docs` y abrir `guia.md`.
    expect(screen.queryByRole("button", { name: "guia.md" })).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: `${t("sidebar.expandFolder")}: docs` }),
    );
    fireEvent.click(screen.getByRole("button", { name: "guia.md" }));
    expect(onSelectFile).toHaveBeenCalledWith("C:\\proyecto\\docs\\guia.md");

    // Creación rápida de archivo.
    fireEvent.click(screen.getByRole("button", { name: t("sidebar.newFile") }));
    const input = screen.getByPlaceholderText(t("sidebar.newFilePlaceholder"));
    fireEvent.change(input, { target: { value: "notas" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(onCreateFile).toHaveBeenCalledWith("C:\\proyecto", "notas");
    });

    // Cambiar a la pestaña Esquema y pulsar un encabezado.
    fireEvent.click(screen.getByRole("tab", { name: t("sidebar.tabOutline") }));
    expect(onTabChange).toHaveBeenCalledWith("outline");

    rerender(
      <Sidebar
        isOpen={true}
        activeTab="outline"
        onTabChange={onTabChange}
        folderPath={"C:\\proyecto"}
        nodes={tree}
        activeFilePath={"C:\\proyecto\\inicio.md"}
        onOpenFolder={vi.fn()}
        onSelectFile={onSelectFile}
        onCreateFile={onCreateFile}
        onCreateFolder={vi.fn().mockResolvedValue(null)}
        outlineItems={outline}
        activeOutlineIndex={1}
        onSelectOutlineItem={onSelectOutlineItem}
      />,
    );

    const activeHeading = screen.getByRole("button", { name: "Detalles" });
    expect(activeHeading.getAttribute("aria-current")).toBe("location");
    fireEvent.click(screen.getByRole("button", { name: "Título" }));
    expect(onSelectOutlineItem).toHaveBeenCalledWith(outline[0]);
  });
});

describe("QuickOpenModal", () => {
  it("filtra, navega con flechas, abre con Enter y cierra con Escape", () => {
    const items = buildQuickOpenItems(
      [
        { name: "alfa.md", path: "/notas/alfa.md", isDirectory: false },
        { name: "guía.md", path: "/notas/guía.md", isDirectory: false },
      ],
      ["/recientes/beta.md"],
      "/notas",
    );
    const onSelect = vi.fn();
    const onClose = vi.fn();

    render(<QuickOpenModal isOpen={true} items={items} onSelect={onSelect} onClose={onClose} />);

    const input = screen.getByPlaceholderText(t("quickOpen.placeholder"));
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSelect).toHaveBeenCalledWith("/notas/alfa.md");
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.change(input, { target: { value: "guia" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("option").textContent).toContain("guía.md");

    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("SettingsModal", () => {
  it("permite modificar tema, tipografía, tamaño, ancho y visibilidad de barra de estado", () => {
    const onChange = vi.fn();
    const onClose = vi.fn();
    const initial = {
      ...DEFAULT_SETTINGS,
      recentFiles: ["/a.md"],
    };

    render(
      <SettingsModal isOpen={true} settings={initial} onChange={onChange} onClose={onClose} />,
    );

    fireEvent.click(screen.getByRole("radio", { name: t("settings.themeDark") }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ theme: "dark" }));

    fireEvent.click(screen.getByRole("radio", { name: t("settings.fontSerif") }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ fontFamily: "serif" }));

    fireEvent.change(screen.getByLabelText(t("settings.fontSizeLabel")), {
      target: { value: "20" },
    });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ fontSize: 20 }));

    fireEvent.change(screen.getByLabelText(t("settings.lineWidthLabel")), {
      target: { value: "900" },
    });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ lineWidth: 900 }));

    fireEvent.click(screen.getByRole("checkbox", { name: t("settings.showToolbarLabel") }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ showToolbar: false }));

    fireEvent.click(screen.getByRole("checkbox", { name: t("settings.showStatusBarLabel") }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ showStatusBar: false }));

    fireEvent.click(screen.getByRole("button", { name: t("settings.reset") }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        theme: "system",
        fontFamily: "sans",
        fontSize: 16,
        lineWidth: 720,
        showStatusBar: true,
        showToolbar: true,
        recentFiles: ["/a.md"],
      }),
    );
  });
});

describe("StatusBar", () => {
  it("cuenta palabras y muestra archivo, estado sucio, posición y modo", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("   \n\t  ")).toBe(0);
    expect(countWords("una")).toBe(1);
    expect(countWords("uno dos\ntres")).toBe(3);

    const onToggleMode = vi.fn();
    const { rerender } = render(
      <StatusBar
        visible={true}
        documentPath={null}
        dirty={true}
        line={4}
        column={12}
        wordCount={1}
        mode="live"
        onToggleMode={onToggleMode}
      />,
    );

    expect(screen.getByText(t("document.untitled"))).toBeTruthy();
    expect(screen.getByLabelText(t("document.unsavedIndicator"))).toBeTruthy();
    expect(screen.getByText("Ln 4, Col 12")).toBeTruthy();
    expect(screen.getByText("1 palabra")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: t("editor.toggleMode") }));
    expect(onToggleMode).toHaveBeenCalledTimes(1);

    rerender(
      <StatusBar
        visible={false}
        documentPath="C:\\notas\\doc.md"
        dirty={false}
        line={1}
        column={1}
        wordCount={0}
        mode="source"
        onToggleMode={onToggleMode}
      />,
    );
    expect(screen.queryByRole("contentinfo")).toBeNull();
  });
});
