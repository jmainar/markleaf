import { t } from "../i18n";
import { basename } from "../lib/paths";
import { SHORTCUTS, formatShortcut } from "../lib/shortcuts";
import type { EditorMode } from "../types/editor";

export interface StatusBarProps {
  visible: boolean;
  documentPath: string | null;
  dirty: boolean;
  line: number;
  column: number;
  wordCount: number;
  mode: EditorMode;
  onToggleMode: () => void;
}

/** Cuenta palabras separadas por espacios en blanco sin asignar arrays intermedios. */
export function countWords(text: string): number {
  let count = 0;
  let inWord = false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const isSpace =
      code === 32 ||
      code === 9 ||
      code === 10 ||
      code === 13 ||
      code === 12 ||
      code === 11 ||
      code === 160 ||
      (code > 160 && /\s/.test(text[i]!));
    if (isSpace) {
      inWord = false;
    } else if (!inWord) {
      inWord = true;
      count += 1;
    }
  }
  return count;
}

export function StatusBar({
  visible,
  documentPath,
  dirty,
  line,
  column,
  wordCount,
  mode,
  onToggleMode,
}: StatusBarProps) {
  if (!visible) {
    return null;
  }

  const fileName = documentPath ? basename(documentPath) : t("document.untitled");
  const modeLabel = mode === "live" ? t("editor.modeLive") : t("editor.modeSource");
  const wordsLabel =
    wordCount === 1 ? t("statusBar.wordSingular") : t("statusBar.wordPlural");

  return (
    <footer
      aria-label={t("statusBar.ariaLabel")}
      className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-1.5 text-xs text-[var(--color-text-muted)]"
    >
      <div className="flex min-w-0 items-center gap-1.5" title={documentPath ?? fileName}>
        <span className="truncate font-medium text-[var(--color-text)]">{fileName}</span>
        {dirty && (
          <span
            aria-label={t("document.unsavedIndicator")}
            title={t("document.unsavedIndicator")}
            className="text-[var(--color-accent)]"
          >
            •
          </span>
        )}
      </div>

      <div className="flex items-center gap-4">
        <span className="tabular-nums">
          {t("statusBar.line")} {line}, {t("statusBar.column")} {column}
        </span>

        <span className="tabular-nums">
          {wordCount} {wordsLabel}
        </span>

        <button
          type="button"
          onClick={onToggleMode}
          aria-label={t("editor.toggleMode")}
          title={`${t("editor.toggleMode")} (${formatShortcut(SHORTCUTS.toggleEditorMode)})`}
          className="inline-flex items-center gap-1.5 rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-0.5 text-[var(--color-text)] transition-colors hover:border-[var(--color-accent)]"
        >
          <span>{modeLabel}</span>
          <kbd className="font-mono text-[0.65rem] text-[var(--color-text-muted)]">
            {formatShortcut(SHORTCUTS.toggleEditorMode)}
          </kbd>
        </button>
      </div>
    </footer>
  );
}
