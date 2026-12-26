import { useEffect } from "react";
import { t } from "../i18n";
import type { UnsavedChangesChoice } from "../lib/tauri";

export interface UnsavedChangesModalProps {
  documentName: string | null;
  onResolve: (choice: UnsavedChangesChoice) => void;
}

export function UnsavedChangesModal({ documentName, onResolve }: UnsavedChangesModalProps) {
  useEffect(() => {
    if (documentName === null) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onResolve("cancel");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [documentName, onResolve]);

  if (documentName === null) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-backdrop)] px-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onResolve("cancel");
        }
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="unsaved-dialog-title"
        aria-describedby="unsaved-dialog-description"
        className="w-full max-w-md rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--color-shadow)]"
      >
        <h2 id="unsaved-dialog-title" className="text-sm font-semibold text-[var(--color-text)]">
          {t("unsavedDialog.title")}
        </h2>
        <p id="unsaved-dialog-description" className="mt-2 text-xs leading-relaxed text-[var(--color-text-muted)]">
          {t("unsavedDialog.messagePrefix")}
          <span className="font-medium text-[var(--color-text)]">{documentName}</span>
          {t("unsavedDialog.messageSuffix")}
        </p>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => onResolve("cancel")}
            className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-hover)]"
          >
            {t("unsavedDialog.cancel")}
          </button>
          <button
            type="button"
            onClick={() => onResolve("discard")}
            className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 text-xs font-medium text-[var(--color-danger)] transition-colors hover:bg-[var(--color-surface-hover)]"
          >
            {t("unsavedDialog.discard")}
          </button>
          <button
            type="button"
            onClick={() => onResolve("save")}
            className="rounded-md border border-[var(--color-accent)] bg-[var(--color-accent)] px-3 py-1.5 text-xs font-medium text-[var(--color-accent-contrast)] transition-opacity hover:opacity-90"
          >
            {t("unsavedDialog.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
