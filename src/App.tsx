import { useEffect, useRef, useState } from "react";
import { createEditor, type MarkleafEditor } from "./editor/createEditor";
import { SAMPLE_DOCUMENT } from "./editor/sampleDocument";
import { t } from "./i18n";
import { SHORTCUTS, formatShortcut, modKeyLabel } from "./lib/shortcuts";
import type { EditorMode } from "./types/editor";

function LeafMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5 text-[var(--color-accent)]"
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

const FORMAT_HINTS = [
  { label: "editor.formatBold", shortcut: "Mod+B" },
  { label: "editor.formatItalic", shortcut: "Mod+I" },
  { label: "editor.formatStrikethrough", shortcut: "Mod+Shift+X" },
  { label: "editor.formatCode", shortcut: "Mod+E" },
  { label: "editor.formatLink", shortcut: "Mod+K" },
] as const;

/**
 * EditorHost temporal de la Fase 3: monta CodeMirror con un documento de
 * ejemplo y permite alternar entre Live Preview y código fuente.
 * En la Fase 5 se conectará al archivo abierto y a los ajustes.
 */
function EditorHost() {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<MarkleafEditor | null>(null);
  const [mode, setMode] = useState<EditorMode>("live");

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const editor = createEditor({
      parent: container,
      initialContent: SAMPLE_DOCUMENT,
      onModeChange: setMode,
    });
    editorRef.current = editor;

    return () => {
      editor.destroy();
      editorRef.current = null;
    };
  }, []);

  const modeLabel = mode === "live" ? t("editor.modeLive") : t("editor.modeSource");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--color-border)] px-6 py-2 text-xs text-[var(--color-text-muted)]">
        <button
          type="button"
          onClick={() => editorRef.current?.toggleMode()}
          aria-label={t("editor.toggleMode")}
          className="flex items-center gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[var(--color-text)] transition-colors hover:border-[var(--color-accent)]"
        >
          <span className="font-medium">{modeLabel}</span>
          <kbd className="font-mono text-[0.7rem] text-[var(--color-text-muted)]">
            {formatShortcut(SHORTCUTS.toggleEditorMode)}
          </kbd>
        </button>

        <span className="flex items-center gap-1">
          {t("editor.hintMode")}
          <kbd className="font-mono">{formatShortcut(SHORTCUTS.toggleEditorMode)}</kbd>
        </span>

        <span className="flex items-center gap-1">
          {t("editor.hintLink")}
          <kbd className="font-mono">{modKeyLabel()}+clic</kbd>
        </span>

        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {t("editor.hintFormat")}
          {FORMAT_HINTS.map((hint) => (
            <span key={hint.shortcut} className="flex items-center gap-1">
              {t(hint.label)}
              <kbd className="font-mono">{formatShortcut(hint.shortcut)}</kbd>
            </span>
          ))}
        </span>
      </div>

      <div
        ref={containerRef}
        data-testid="editor-host"
        className="min-h-0 flex-1 overflow-hidden"
      />
    </div>
  );
}

/**
 * Shell de la aplicación: cabecera, editor y pie.
 * La barra lateral, la búsqueda rápida y los ajustes llegan en la Fase 5.
 */
export default function App() {
  useEffect(() => {
    document.title = t("app.title");
  }, []);

  return (
    <div className="flex h-screen flex-col bg-[var(--color-bg)] font-sans text-[var(--color-text)]">
      <header className="flex items-center justify-between gap-4 border-b border-[var(--color-border)] px-6 py-3">
        <div className="flex items-center gap-2.5">
          <LeafMark />
          <h1 className="text-base font-semibold tracking-tight">{t("app.name")}</h1>
        </div>
        <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-xs text-[var(--color-text-muted)]">
          {t("shell.phaseBadge")}
        </span>
      </header>

      <EditorHost />

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] px-6 py-2 text-xs text-[var(--color-text-muted)]">
        <span>{t("shell.footer")}</span>
        <span>{t("shell.language")}</span>
      </footer>
    </div>
  );
}
