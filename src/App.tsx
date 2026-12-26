import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import { FloatingFormatMenu } from "./components/FloatingFormatMenu";
import { FormattingToolbar } from "./components/FormattingToolbar";
import { QuickOpenModal } from "./components/QuickOpenModal";
import { SettingsModal } from "./components/SettingsModal";
import { Sidebar, type SidebarTab } from "./components/Sidebar";
import { StatusBar, countWords } from "./components/StatusBar";
import { UnsavedChangesModal } from "./components/UnsavedChangesModal";
import { insertImageMarkdown } from "./editor/commands";
import { createEditor, type MarkleafEditor } from "./editor/createEditor";
import { t } from "./i18n";
import { extractOutline, findActiveOutlineIndex } from "./lib/markdownOutline";
import {
  basename,
  dirname,
  joinPath,
  normalizePathKey,
  relativeToFolder,
} from "./lib/paths";
import { buildQuickOpenItems } from "./lib/quickOpen";
import { SHORTCUTS, formatShortcut, matchesShortcut } from "./lib/shortcuts";
import {
  addRecentFile,
  addRecentFolder,
  confirmUnsavedChangesNative,
  createFile,
  createFolder,
  importImage,
  isTauriRuntime,
  listFolderTree,
  loadSettings,
  onCloseRequested,
  openFolderDialog,
  openImageFileDialog,
  openMarkdownFileDialog,
  readFile,
  saveFile,
  saveMarkdownFileDialog,
  saveSettings,
  setHasUnsavedChanges,
  showMessage,
  type UnsavedChangesChoice,
} from "./lib/tauri";
import {
  DEFAULT_SETTINGS,
  type EditorMode,
  type FileNode,
  type FontFamilyPreference,
  type OutlineItem,
  type Settings,
} from "./types/editor";

const MAX_RECENTS = 10;
/** Umbral a partir del cual se difieren métricas pesadas al teclear para mantener fluidez (>50 KB / >500 KB). */
const LARGE_DOC_THRESHOLD = 50_000;
const LARGE_DOC_METRICS_DEBOUNCE_MS = 150;

function LeafMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0 text-[var(--color-accent)]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 19C5 11 9.5 6.5 19 5c0 9.5-4.5 14-12.5 14H5Z" />
      <path d="M5 19c2.8-3.8 6.2-6.8 10.5-9" />
    </svg>
  );
}

function SidebarIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
      <path d="M7.5 3.5v13" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="8.75" cy="8.75" r="5.25" />
      <path d="m12.75 12.75 4 4" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="10" cy="10" r="2.75" />
      <path d="M10 2.5v2M10 15.5v2M3.5 10h2M14.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4" />
    </svg>
  );
}

function ToolbarIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
      <path d="M2.5 8h15" />
      <path d="M5.5 5.75h1.5M9.25 5.75h1.5M13 5.75h1.5" />
    </svg>
  );
}

function fontFamilyCssVar(family: FontFamilyPreference): string {
  switch (family) {
    case "serif":
      return "var(--font-serif)";
    case "mono":
      return "var(--font-mono)";
    case "sans":
    default:
      return "var(--font-sans)";
  }
}

function pushLocalRecent(list: readonly string[], item: string): string[] {
  if (item.trim().length === 0) {
    return [...list];
  }
  const key = normalizePathKey(item);
  return [item, ...list.filter((entry) => normalizePathKey(entry) !== key)].slice(0, MAX_RECENTS);
}

function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function sortFileNodes(nodes: FileNode[]): FileNode[] {
  return [...nodes].sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) {
      return a.isDirectory ? -1 : 1;
    }
    return a.name.localeCompare(b.name, "es", { sensitivity: "base" });
  });
}

function insertEmptyFolder(
  nodes: readonly FileNode[],
  rootFolder: string,
  targetPath: string,
): FileNode[] {
  const relative = relativeToFolder(rootFolder, targetPath);
  if (!relative) {
    return [...nodes];
  }
  const segments = relative.split("/").filter(Boolean);
  if (segments.length === 0) {
    return [...nodes];
  }

  const insertAt = (
    list: readonly FileNode[],
    currentDir: string,
    index: number,
  ): FileNode[] => {
    const segment = segments[index];
    if (!segment) {
      return [...list];
    }
    const nextPath = joinPath(currentDir, segment);
    const nextKey = normalizePathKey(nextPath);
    const existingIndex = list.findIndex(
      (node) => node.isDirectory && normalizePathKey(node.path) === nextKey,
    );

    if (existingIndex >= 0) {
      if (index === segments.length - 1) {
        return [...list];
      }
      const existing = list[existingIndex]!;
      const updatedChild: FileNode = {
        ...existing,
        children: insertAt(existing.children ?? [], existing.path, index + 1),
      };
      const copy = [...list];
      copy[existingIndex] = updatedChild;
      return copy;
    }

    const newNode: FileNode = {
      name: segment,
      path: nextPath,
      isDirectory: true,
      children:
        index === segments.length - 1 ? [] : insertAt([], nextPath, index + 1),
    };
    return sortFileNodes([...list, newNode]);
  };

  return insertAt(nodes, rootFolder, 0);
}

export default function App() {
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<MarkleafEditor | null>(null);
  const [editorView, setEditorView] = useState<EditorView | null>(null);

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const settingsSaveSeqRef = useRef(0);

  const [documentPath, setDocumentPath] = useState<string | null>(null);
  const documentPathRef = useRef<string | null>(null);
  const savedContentRef = useRef<string>("");
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);

  const [mode, setMode] = useState<EditorMode>("live");
  const [cursorLine, setCursorLine] = useState(1);
  const [cursorColumn, setCursorColumn] = useState(1);
  const [cursorOffset, setCursorOffset] = useState(0);
  const [wordCount, setWordCount] = useState(0);
  const [outlineItems, setOutlineItems] = useState<OutlineItem[]>([]);
  const [selectionVersion, setSelectionVersion] = useState(0);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("files");
  const [folderPath, setFolderPath] = useState<string | null>(null);
  const folderPathRef = useRef<string | null>(null);
  const [folderTree, setFolderTree] = useState<FileNode[]>([]);
  const [createdEmptyFolders, setCreatedEmptyFolders] = useState<string[]>([]);

  const [quickOpenOpen, setQuickOpenOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const fileMenuContainerRef = useRef<HTMLDivElement>(null);

  const [unsavedDialogName, setUnsavedDialogName] = useState<string | null>(null);
  const pendingConfirmResolveRef = useRef<((choice: UnsavedChangesChoice) => void) | null>(null);
  const confirmInFlightRef = useRef(false);
  const metricsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPendingMetrics = useCallback(() => {
    if (metricsTimerRef.current !== null) {
      clearTimeout(metricsTimerRef.current);
      metricsTimerRef.current = null;
    }
  }, []);

  // Sincronizar refs para handlers asíncronos y cierre de ventana.
  documentPathRef.current = documentPath;
  dirtyRef.current = dirty;
  folderPathRef.current = folderPath;

  const displayedTree = useMemo(() => {
    if (!folderPath || createdEmptyFolders.length === 0) {
      return folderTree;
    }
    return createdEmptyFolders.reduce<FileNode[]>(
      (acc, emptyPath) => insertEmptyFolder(acc, folderPath, emptyPath),
      folderTree,
    );
  }, [folderPath, folderTree, createdEmptyFolders]);

  const quickOpenItems = useMemo(
    () => buildQuickOpenItems(folderTree, settings.recentFiles, folderPath),
    [folderTree, settings.recentFiles, folderPath],
  );

  const activeOutlineIndex = useMemo(
    () => findActiveOutlineIndex(outlineItems, cursorOffset),
    [outlineItems, cursorOffset],
  );

  const syncEditorMetrics = useCallback((editor: MarkleafEditor) => {
    const state = editor.view.state;
    const internalText = state.doc.toString();
    const head = state.selection.main.head;
    const lineInfo = state.doc.lineAt(head);

    setOutlineItems(extractOutline(internalText));
    setWordCount(countWords(internalText));
    setCursorOffset(head);
    setCursorLine(lineInfo.number);
    setCursorColumn(head - lineInfo.from + 1);
    setSelectionVersion((version) => version + 1);
  }, []);

  // Cargar ajustes iniciales al arrancar (con fallback seguro fuera de Tauri).
  useEffect(() => {
    let cancelled = false;
    loadSettings()
      .then((loaded) => {
        if (!cancelled) {
          setSettings(loaded);
        }
      })
      .catch(() => {
        // Fuera de Tauri o en tests sin mock se mantienen los valores por defecto.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Aplicar tema, tipografía, tamaño de fuente y ancho de lectura en caliente.
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === "system") {
      root.removeAttribute("data-theme");
    } else {
      root.dataset.theme = settings.theme;
    }
    root.style.setProperty("--editor-font-family", fontFamilyCssVar(settings.fontFamily));
    root.style.setProperty("--editor-font-size", `${settings.fontSize}px`);
    root.style.setProperty("--editor-line-width", `${settings.lineWidth}px`);
  }, [settings.theme, settings.fontFamily, settings.fontSize, settings.lineWidth]);

  // Actualizar el título de la ventana y sincronizar el estado `dirty` con Rust.
  useEffect(() => {
    const fileName = documentPath ? basename(documentPath) : t("document.untitled");
    document.title = `${dirty ? "• " : ""}${fileName} — ${t("app.name")}`;
  }, [documentPath, dirty]);

  useEffect(() => {
    setHasUnsavedChanges(dirty).catch(() => {
      // Fuera de Tauri no existe el comando de ventana.
    });
  }, [dirty]);

  // Montar el editor CodeMirror 6 una sola vez.
  useEffect(() => {
    const container = editorContainerRef.current;
    if (!container) {
      return;
    }

    const editor = createEditor({
      parent: container,
      initialContent: "",
      documentPath: null,
      placeholderText: t("editor.placeholder"),
      onModeChange: setMode,
      onChange: (update) => {
        const docLength = update.state.doc.length;
        if (docLength <= LARGE_DOC_THRESHOLD) {
          cancelPendingMetrics();
          const currentText = editor.getText();
          setDirty(currentText !== savedContentRef.current);
          const internalText = update.state.doc.toString();
          setWordCount(countWords(internalText));
          setOutlineItems(extractOutline(internalText));
          return;
        }

        // En documentos extensos (>50 KB / >500 KB) marcamos sucio al instante
        // y diferimos el recálculo completo de palabras/outline/igualdad exacta.
        if (!dirtyRef.current) {
          dirtyRef.current = true;
          setDirty(true);
        }
        cancelPendingMetrics();
        metricsTimerRef.current = setTimeout(() => {
          metricsTimerRef.current = null;
          if (!editorRef.current) {
            return;
          }
          const latestEditor = editorRef.current;
          const currentText = latestEditor.getText();
          const isNowDirty = currentText !== savedContentRef.current;
          dirtyRef.current = isNowDirty;
          setDirty(isNowDirty);
          const internalText = latestEditor.view.state.doc.toString();
          setWordCount(countWords(internalText));
          setOutlineItems(extractOutline(internalText));
        }, LARGE_DOC_METRICS_DEBOUNCE_MS);
      },
      onSelectionChange: (update) => {
        const head = update.state.selection.main.head;
        const lineInfo = update.state.doc.lineAt(head);
        setCursorOffset(head);
        setCursorLine(lineInfo.number);
        setCursorColumn(head - lineInfo.from + 1);
        setSelectionVersion((version) => version + 1);
      },
    });

    editorRef.current = editor;
    setEditorView(editor.view);
    syncEditorMetrics(editor);

    return () => {
      cancelPendingMetrics();
      editor.destroy();
      editorRef.current = null;
      setEditorView(null);
    };
  }, [cancelPendingMetrics, syncEditorMetrics]);

  // Cerrar menú desplegable de Archivo al hacer clic fuera o pulsar Escape.
  useEffect(() => {
    if (!fileMenuOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (
        fileMenuContainerRef.current &&
        !fileMenuContainerRef.current.contains(event.target as Node)
      ) {
        setFileMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFileMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [fileMenuOpen]);

  const handleSettingsChange = useCallback((next: Settings) => {
    setSettings(next);
    const seq = ++settingsSaveSeqRef.current;
    saveSettings(next)
      .then((persisted) => {
        if (seq === settingsSaveSeqRef.current) {
          setSettings(persisted);
        }
      })
      .catch((error) => {
        if (isTauriRuntime()) {
          void showMessage(`${t("errors.saveSettings")} ${formatError(error)}`);
        }
      });
  }, []);

  const recordRecentFile = useCallback((path: string) => {
    addRecentFile(path)
      .then((updated) => {
        setSettings(updated);
      })
      .catch(() => {
        setSettings((prev) => ({
          ...prev,
          recentFiles: pushLocalRecent(prev.recentFiles, path),
        }));
      });
  }, []);

  const recordRecentFolder = useCallback((path: string) => {
    addRecentFolder(path)
      .then((updated) => {
        setSettings(updated);
      })
      .catch(() => {
        setSettings((prev) => ({
          ...prev,
          recentFolders: pushLocalRecent(prev.recentFolders, path),
        }));
      });
  }, []);

  const refreshOpenFolder = useCallback(async (targetFolder?: string | null) => {
    const folder = targetFolder ?? folderPathRef.current;
    if (!folder) {
      return;
    }
    try {
      const tree = await listFolderTree(folder);
      setFolderTree(tree);
    } catch {
      // Si la carpeta ya no es accesible, mantenemos el árbol actual.
    }
  }, []);

  const handleSaveAs = useCallback(async (): Promise<boolean> => {
    const editor = editorRef.current;
    if (!editor) {
      return false;
    }

    const defaultPath =
      documentPathRef.current ??
      (folderPathRef.current
        ? joinPath(folderPathRef.current, t("document.defaultFileName"))
        : t("document.defaultFileName"));

    let targetPath: string | null = null;
    try {
      targetPath = await saveMarkdownFileDialog(defaultPath);
    } catch (error) {
      await showMessage(`${t("errors.saveFile")} ${formatError(error)}`);
      return false;
    }

    if (!targetPath) {
      return false;
    }

    const content = editor.getText();
    try {
      await saveFile(targetPath, content);
    } catch (error) {
      await showMessage(`${t("errors.saveFile")} ${formatError(error)}`);
      return false;
    }

    cancelPendingMetrics();
    savedContentRef.current = content;
    setDocumentPath(targetPath);
    documentPathRef.current = targetPath;
    setDirty(false);
    dirtyRef.current = false;
    editor.setDocumentPath(targetPath);
    recordRecentFile(targetPath);

    if (folderPathRef.current && relativeToFolder(folderPathRef.current, targetPath)) {
      await refreshOpenFolder(folderPathRef.current);
    }

    return true;
  }, [cancelPendingMetrics, recordRecentFile, refreshOpenFolder]);

  const handleSave = useCallback(async (): Promise<boolean> => {
    const editor = editorRef.current;
    if (!editor) {
      return false;
    }

    const currentPath = documentPathRef.current;
    if (!currentPath) {
      return handleSaveAs();
    }

    const content = editor.getText();
    try {
      await saveFile(currentPath, content);
    } catch (error) {
      await showMessage(`${t("errors.saveFile")} ${formatError(error)}`);
      return false;
    }

    cancelPendingMetrics();
    savedContentRef.current = content;
    setDirty(false);
    dirtyRef.current = false;
    return true;
  }, [cancelPendingMetrics, handleSaveAs]);

  const askUnsavedChanges = useCallback(
    async (documentName: string): Promise<UnsavedChangesChoice> => {
      const nativeChoice = await confirmUnsavedChangesNative(documentName);
      if (nativeChoice !== null) {
        return nativeChoice;
      }

      return new Promise<UnsavedChangesChoice>((resolve) => {
        pendingConfirmResolveRef.current = resolve;
        setUnsavedDialogName(documentName);
      });
    },
    [],
  );

  const handleResolveUnsavedModal = useCallback((choice: UnsavedChangesChoice) => {
    setUnsavedDialogName(null);
    const resolve = pendingConfirmResolveRef.current;
    pendingConfirmResolveRef.current = null;
    resolve?.(choice);
  }, []);

  const ensureCanReplaceDocument = useCallback(async (): Promise<boolean> => {
    if (!dirtyRef.current) {
      return true;
    }
    if (confirmInFlightRef.current) {
      return false;
    }

    confirmInFlightRef.current = true;
    try {
      const fileName = documentPathRef.current
        ? basename(documentPathRef.current)
        : t("document.untitled");
      const choice = await askUnsavedChanges(fileName);
      if (choice === "discard") {
        return true;
      }
      if (choice === "save") {
        return await handleSave();
      }
      return false;
    } finally {
      confirmInFlightRef.current = false;
    }
  }, [askUnsavedChanges, handleSave]);

  // Conectar la intercepción nativa de cierre con cambios sin guardar.
  const ensureCanReplaceRef = useRef(ensureCanReplaceDocument);
  ensureCanReplaceRef.current = ensureCanReplaceDocument;

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    onCloseRequested(() => ensureCanReplaceRef.current())
      .then((fn) => {
        if (active) {
          unlisten = fn;
        } else {
          fn();
        }
      })
      .catch(() => {
        // Fuera de Tauri no existe el bus de eventos nativo.
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const handleNewFile = useCallback(async () => {
    setFileMenuOpen(false);
    setQuickOpenOpen(false);
    setSettingsOpen(false);
    if (!(await ensureCanReplaceDocument())) {
      return;
    }
    cancelPendingMetrics();
    const editor = editorRef.current;
    savedContentRef.current = "";
    setDocumentPath(null);
    documentPathRef.current = null;
    setDirty(false);
    dirtyRef.current = false;
    if (editor) {
      editor.setDocumentPath(null);
      editor.setText("");
      syncEditorMetrics(editor);
      editor.focus();
    }
  }, [cancelPendingMetrics, ensureCanReplaceDocument, syncEditorMetrics]);

  const openFileByPath = useCallback(
    async (path: string) => {
      setFileMenuOpen(false);
      setQuickOpenOpen(false);
      setSettingsOpen(false);
      if (
        documentPathRef.current &&
        normalizePathKey(documentPathRef.current) === normalizePathKey(path)
      ) {
        editorRef.current?.focus();
        return;
      }

      if (!(await ensureCanReplaceDocument())) {
        return;
      }

      let content: string;
      try {
        content = await readFile(path);
      } catch (error) {
        await showMessage(`${t("errors.openFile")} ${formatError(error)}`);
        return;
      }

      cancelPendingMetrics();
      const editor = editorRef.current;
      savedContentRef.current = content;
      setDocumentPath(path);
      documentPathRef.current = path;
      setDirty(false);
      dirtyRef.current = false;

      if (editor) {
        editor.setDocumentPath(path);
        editor.setText(content);
        syncEditorMetrics(editor);
        editor.focus();
      }
      recordRecentFile(path);
    },
    [cancelPendingMetrics, ensureCanReplaceDocument, recordRecentFile, syncEditorMetrics],
  );

  const handleOpenFileDialog = useCallback(async () => {
    setFileMenuOpen(false);
    const defaultDir =
      (documentPathRef.current ? dirname(documentPathRef.current) : null) ??
      folderPathRef.current ??
      undefined;

    let selected: string | null = null;
    try {
      selected = await openMarkdownFileDialog(defaultDir);
    } catch (error) {
      await showMessage(`${t("errors.openFile")} ${formatError(error)}`);
      return;
    }

    if (selected) {
      await openFileByPath(selected);
    }
  }, [openFileByPath]);

  const openFolderByPath = useCallback(
    async (path: string) => {
      setFileMenuOpen(false);
      try {
        const tree = await listFolderTree(path);
        setFolderPath(path);
        folderPathRef.current = path;
        setFolderTree(tree);
        setCreatedEmptyFolders([]);
        setSidebarOpen(true);
        setSidebarTab("files");
        recordRecentFolder(path);
      } catch (error) {
        await showMessage(`${t("errors.openFolder")} ${formatError(error)}`);
      }
    },
    [recordRecentFolder],
  );

  const handleOpenFolderDialog = useCallback(async () => {
    setFileMenuOpen(false);
    let selected: string | null = null;
    try {
      selected = await openFolderDialog(folderPathRef.current ?? undefined);
    } catch (error) {
      await showMessage(`${t("errors.openFolder")} ${formatError(error)}`);
      return;
    }
    if (selected) {
      await openFolderByPath(selected);
    }
  }, [openFolderByPath]);

  const handleCreateFile = useCallback(
    async (parentDir: string, rawName: string): Promise<string | null> => {
      const hasMarkdownExt = /\.(md|markdown)$/i.test(rawName);
      const fileName = hasMarkdownExt ? rawName : `${rawName}.md`;
      const fullPath = joinPath(parentDir, fileName);

      try {
        await createFile(fullPath);
      } catch (error) {
        return `${t("errors.createFile")} ${formatError(error)}`;
      }

      const parentKey = normalizePathKey(parentDir);
      setCreatedEmptyFolders((prev) =>
        prev.filter((item) => normalizePathKey(item) !== parentKey),
      );
      await refreshOpenFolder();
      await openFileByPath(fullPath);
      return null;
    },
    [openFileByPath, refreshOpenFolder],
  );

  const handleCreateFolder = useCallback(
    async (parentDir: string, rawName: string): Promise<string | null> => {
      const fullPath = joinPath(parentDir, rawName);
      try {
        await createFolder(fullPath);
      } catch (error) {
        return `${t("errors.createFolder")} ${formatError(error)}`;
      }

      setCreatedEmptyFolders((prev) => {
        const key = normalizePathKey(fullPath);
        if (prev.some((entry) => normalizePathKey(entry) === key)) {
          return prev;
        }
        return [...prev, fullPath];
      });
      return null;
    },
    [],
  );

  const handleSelectOutlineItem = useCallback((item: OutlineItem) => {
    editorRef.current?.scrollToPosition(item.from);
  }, []);

  const handleInsertImage = useCallback(async () => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }

    const currentDoc = documentPathRef.current;
    if (!currentDoc) {
      await showMessage(t("toolbar.insertImageUnsaved"));
      editor.focus();
      return;
    }

    let selectedPath: string | null = null;
    try {
      selectedPath = await openImageFileDialog(dirname(currentDoc));
    } catch (error) {
      await showMessage(`${t("toolbar.insertImageError")} ${formatError(error)}`);
      return;
    }

    if (!selectedPath) {
      editor.focus();
      return;
    }

    try {
      const saved = await importImage(currentDoc, selectedPath);
      insertImageMarkdown(
        {
          state: editor.view.state,
          dispatch: (transaction) => editor.view.dispatch(transaction),
        },
        saved.relativePath,
      );
      editor.focus();
    } catch (error) {
      await showMessage(`${t("toolbar.insertImageError")} ${formatError(error)}`);
    }
  }, []);

  // Atajos globales de escritorio.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (unsavedDialogName !== null) {
        return;
      }

      if (matchesShortcut(event, SHORTCUTS.save)) {
        event.preventDefault();
        void handleSave();
        return;
      }
      if (matchesShortcut(event, SHORTCUTS.saveAs)) {
        event.preventDefault();
        void handleSaveAs();
        return;
      }
      if (matchesShortcut(event, SHORTCUTS.newFile)) {
        event.preventDefault();
        void handleNewFile();
        return;
      }
      if (matchesShortcut(event, SHORTCUTS.openFile)) {
        event.preventDefault();
        void handleOpenFileDialog();
        return;
      }
      if (matchesShortcut(event, SHORTCUTS.openFolder)) {
        event.preventDefault();
        void handleOpenFolderDialog();
        return;
      }
      if (matchesShortcut(event, SHORTCUTS.quickOpen)) {
        event.preventDefault();
        setSettingsOpen(false);
        setFileMenuOpen(false);
        setQuickOpenOpen((open) => !open);
        return;
      }
      if (matchesShortcut(event, SHORTCUTS.toggleSidebar)) {
        event.preventDefault();
        setSidebarOpen((open) => !open);
        return;
      }
      if (matchesShortcut(event, SHORTCUTS.settings)) {
        event.preventDefault();
        setQuickOpenOpen(false);
        setFileMenuOpen(false);
        setSettingsOpen((open) => !open);
        return;
      }

      if (event.defaultPrevented) {
        return;
      }

      if (matchesShortcut(event, SHORTCUTS.toggleEditorMode)) {
        event.preventDefault();
        editorRef.current?.toggleMode();
        return;
      }
      if (matchesShortcut(event, SHORTCUTS.find)) {
        event.preventDefault();
        editorRef.current?.openSearch();
        return;
      }
      if (matchesShortcut(event, SHORTCUTS.replace)) {
        event.preventDefault();
        editorRef.current?.openReplace();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    unsavedDialogName,
    handleSave,
    handleSaveAs,
    handleNewFile,
    handleOpenFileDialog,
    handleOpenFolderDialog,
  ]);

  const currentFileName = documentPath ? basename(documentPath) : t("document.untitled");

  const headerButtonClass =
    "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--color-bg)] font-sans text-[var(--color-text)]">
      {/* Cabecera mínima: sin barra fija de formato */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label={t("header.toggleSidebar")}
            aria-pressed={sidebarOpen}
            title={`${t("header.toggleSidebar")} (${formatShortcut(SHORTCUTS.toggleSidebar)})`}
            className={`${headerButtonClass} ${
              sidebarOpen ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]" : ""
            }`}
          >
            <SidebarIcon />
          </button>

          <div className="flex min-w-0 items-center gap-2">
            <LeafMark />
            <h1 className="text-sm font-semibold tracking-tight text-[var(--color-text)]">
              {t("app.name")}
            </h1>
            <span aria-hidden="true" className="text-xs text-[var(--color-border)]">
              /
            </span>
            <span
              data-testid="document-title"
              title={documentPath ?? currentFileName}
              className="truncate text-xs text-[var(--color-text-muted)]"
            >
              {currentFileName}
            </span>
            {dirty && (
              <span
                aria-label={t("document.unsavedIndicator")}
                title={t("document.unsavedIndicator")}
                className="text-sm leading-none text-[var(--color-accent)]"
              >
                •
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setFileMenuOpen(false);
              setQuickOpenOpen(true);
            }}
            aria-label={t("header.quickOpen")}
            title={`${t("header.quickOpen")} (${formatShortcut(SHORTCUTS.quickOpen)})`}
            className={headerButtonClass}
          >
            <SearchIcon />
            <span className="hidden sm:inline">{t("header.quickOpenShort")}</span>
            <kbd className="hidden rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-1 py-0.5 font-mono text-[0.65rem] text-[var(--color-text-muted)] md:inline">
              {formatShortcut(SHORTCUTS.quickOpen)}
            </kbd>
          </button>

          {/* Menú discreto de Archivo y recientes */}
          <div ref={fileMenuContainerRef} className="relative">
            <button
              type="button"
              onClick={() => setFileMenuOpen((open) => !open)}
              aria-label={t("header.fileMenu")}
              aria-haspopup="menu"
              aria-expanded={fileMenuOpen}
              className={`${headerButtonClass} ${
                fileMenuOpen ? "bg-[var(--color-surface-hover)] text-[var(--color-text)]" : ""
              }`}
            >
              <span>{t("header.fileMenuShort")}</span>
            </button>

            {fileMenuOpen && (
              <div
                role="menu"
                aria-label={t("header.fileMenu")}
                className="absolute right-0 top-full z-40 mt-1.5 w-72 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 text-xs shadow-[var(--color-shadow)]"
              >
                <div className="space-y-0.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleNewFile()}
                    className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                  >
                    <span>{t("header.newFile")}</span>
                    <kbd className="font-mono text-[0.68rem] text-[var(--color-text-muted)]">
                      {formatShortcut(SHORTCUTS.newFile)}
                    </kbd>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleOpenFileDialog()}
                    className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                  >
                    <span>{t("header.openFile")}</span>
                    <kbd className="font-mono text-[0.68rem] text-[var(--color-text-muted)]">
                      {formatShortcut(SHORTCUTS.openFile)}
                    </kbd>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleOpenFolderDialog()}
                    className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                  >
                    <span>{t("header.openFolder")}</span>
                    <kbd className="font-mono text-[0.68rem] text-[var(--color-text-muted)]">
                      {formatShortcut(SHORTCUTS.openFolder)}
                    </kbd>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setFileMenuOpen(false);
                      void handleSave();
                    }}
                    className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                  >
                    <span>{t("header.save")}</span>
                    <kbd className="font-mono text-[0.68rem] text-[var(--color-text-muted)]">
                      {formatShortcut(SHORTCUTS.save)}
                    </kbd>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setFileMenuOpen(false);
                      void handleSaveAs();
                    }}
                    className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                  >
                    <span>{t("header.saveAs")}</span>
                    <kbd className="font-mono text-[0.68rem] text-[var(--color-text-muted)]">
                      {formatShortcut(SHORTCUTS.saveAs)}
                    </kbd>
                  </button>
                </div>

                <div className="my-1.5 border-t border-[var(--color-border)]" />

                <div className="px-2.5 py-1 text-[0.68rem] font-medium text-[var(--color-text-muted)]">
                  {t("header.recentFiles")}
                </div>
                {settings.recentFiles.length === 0 ? (
                  <p className="px-2.5 py-1 text-[0.7rem] text-[var(--color-text-muted)]">
                    {t("header.noRecents")}
                  </p>
                ) : (
                  <div className="max-h-36 overflow-y-auto">
                    {settings.recentFiles.map((filePath) => (
                      <button
                        key={filePath}
                        type="button"
                        role="menuitem"
                        title={filePath}
                        onClick={() => void openFileByPath(filePath)}
                        className="flex w-full flex-col rounded-md px-2.5 py-1 text-left hover:bg-[var(--color-surface-hover)]"
                      >
                        <span className="truncate font-medium text-[var(--color-text)]">
                          {basename(filePath)}
                        </span>
                        <span className="truncate text-[0.68rem] text-[var(--color-text-muted)]">
                          {filePath}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="my-1.5 border-t border-[var(--color-border)]" />

                <div className="px-2.5 py-1 text-[0.68rem] font-medium text-[var(--color-text-muted)]">
                  {t("header.recentFolders")}
                </div>
                {settings.recentFolders.length === 0 ? (
                  <p className="px-2.5 py-1 text-[0.7rem] text-[var(--color-text-muted)]">
                    {t("header.noRecents")}
                  </p>
                ) : (
                  <div className="max-h-28 overflow-y-auto">
                    {settings.recentFolders.map((recentFolder) => (
                      <button
                        key={recentFolder}
                        type="button"
                        role="menuitem"
                        title={recentFolder}
                        onClick={() => void openFolderByPath(recentFolder)}
                        className="flex w-full flex-col rounded-md px-2.5 py-1 text-left hover:bg-[var(--color-surface-hover)]"
                      >
                        <span className="truncate font-medium text-[var(--color-text)]">
                          {basename(recentFolder) || recentFolder}
                        </span>
                        <span className="truncate text-[0.68rem] text-[var(--color-text-muted)]">
                          {recentFolder}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() =>
              handleSettingsChange({ ...settings, showToolbar: !settings.showToolbar })
            }
            aria-label={t("header.toggleToolbar")}
            aria-pressed={settings.showToolbar}
            title={t("header.toggleToolbar")}
            className={`${headerButtonClass} ${
              settings.showToolbar
                ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                : ""
            }`}
          >
            <ToolbarIcon />
          </button>

          <button
            type="button"
            onClick={() => {
              setQuickOpenOpen(false);
              setFileMenuOpen(false);
              setSettingsOpen(true);
            }}
            aria-label={t("header.settings")}
            title={`${t("header.settings")} (${formatShortcut(SHORTCUTS.settings)})`}
            className={headerButtonClass}
          >
            <SettingsIcon />
          </button>
        </div>
      </header>

      {/* Zona principal: barra lateral colapsable + editor */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          isOpen={sidebarOpen}
          activeTab={sidebarTab}
          onTabChange={setSidebarTab}
          folderPath={folderPath}
          nodes={displayedTree}
          activeFilePath={documentPath}
          onOpenFolder={() => void handleOpenFolderDialog()}
          onSelectFile={(path) => void openFileByPath(path)}
          onCreateFile={handleCreateFile}
          onCreateFolder={handleCreateFolder}
          outlineItems={outlineItems}
          activeOutlineIndex={activeOutlineIndex}
          onSelectOutlineItem={handleSelectOutlineItem}
        />

        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <FormattingToolbar
            visible={settings.showToolbar}
            view={editorView}
            selectionVersion={selectionVersion}
            onInsertImage={() => void handleInsertImage()}
          />
          <div
            ref={editorContainerRef}
            data-testid="editor-host"
            className="min-h-0 flex-1 overflow-hidden"
          />
          <FloatingFormatMenu view={editorView} selectionVersion={selectionVersion} />
        </main>
      </div>

      {/* Barra de estado opcional */}
      <StatusBar
        visible={settings.showStatusBar}
        documentPath={documentPath}
        dirty={dirty}
        line={cursorLine}
        column={cursorColumn}
        wordCount={wordCount}
        mode={mode}
        onToggleMode={() => editorRef.current?.toggleMode()}
      />

      {/* Modales */}
      <QuickOpenModal
        isOpen={quickOpenOpen}
        items={quickOpenItems}
        onSelect={(path) => void openFileByPath(path)}
        onClose={() => setQuickOpenOpen(false)}
      />

      <SettingsModal
        isOpen={settingsOpen}
        settings={settings}
        onChange={handleSettingsChange}
        onClose={() => setSettingsOpen(false)}
      />

      <UnsavedChangesModal
        documentName={unsavedDialogName}
        onResolve={handleResolveUnsavedModal}
      />
    </div>
  );
}
