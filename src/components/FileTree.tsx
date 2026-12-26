import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { t } from "../i18n";
import { basename, normalizePathKey } from "../lib/paths";
import { SHORTCUTS, formatShortcut } from "../lib/shortcuts";
import type { FileNode } from "../types/editor";

export interface FileTreeProps {
  folderPath: string | null;
  nodes: readonly FileNode[];
  activeFilePath: string | null;
  onOpenFolder: () => void;
  onSelectFile: (path: string) => void;
  onCreateFile: (parentDir: string, name: string) => Promise<string | null>;
  onCreateFolder: (parentDir: string, name: string) => Promise<string | null>;
}

type CreationMode = {
  kind: "file" | "folder";
  parentDir: string;
};

function findAncestorPaths(
  nodes: readonly FileNode[],
  targetKey: string,
  ancestors: string[] = [],
): string[] | null {
  for (const node of nodes) {
    if (normalizePathKey(node.path) === targetKey) {
      return ancestors;
    }
    if (node.isDirectory && node.children) {
      const found = findAncestorPaths(node.children, targetKey, [...ancestors, node.path]);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

export function FileTree({
  folderPath,
  nodes,
  activeFilePath,
  onOpenFolder,
  onSelectFile,
  onCreateFile,
  onCreateFolder,
}: FileTreeProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [creation, setCreation] = useState<CreationMode | null>(null);
  const [draftName, setDraftName] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const activeKey = useMemo(
    () => (activeFilePath ? normalizePathKey(activeFilePath) : null),
    [activeFilePath],
  );

  // Al cambiar de carpeta abierta se reinicia el estado de creación.
  useEffect(() => {
    setCreation(null);
    setDraftName("");
    setErrorMessage(null);
  }, [folderPath]);

  // Expandir automáticamente las carpetas ancestras del archivo activo.
  useEffect(() => {
    if (!activeKey) {
      return;
    }
    const ancestors = findAncestorPaths(nodes, activeKey);
    if (!ancestors || ancestors.length === 0) {
      return;
    }
    setExpanded((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const path of ancestors) {
        const key = normalizePathKey(path);
        if (!next.has(key)) {
          next.add(key);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [nodes, activeKey]);

  useEffect(() => {
    if (creation) {
      inputRef.current?.focus();
    }
  }, [creation]);

  const startCreation = (kind: "file" | "folder", parentDir: string) => {
    setCreation({ kind, parentDir });
    setDraftName("");
    setErrorMessage(null);
    if (folderPath && normalizePathKey(parentDir) !== normalizePathKey(folderPath)) {
      setExpanded((prev) => {
        const next = new Set(prev);
        next.add(normalizePathKey(parentDir));
        return next;
      });
    }
  };

  const cancelCreation = () => {
    setCreation(null);
    setDraftName("");
    setErrorMessage(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!creation || submitting) {
      return;
    }
    const trimmed = draftName.trim();
    if (
      trimmed.length === 0 ||
      trimmed === "." ||
      trimmed === ".." ||
      trimmed.includes("/") ||
      trimmed.includes("\\")
    ) {
      setErrorMessage(t("sidebar.invalidName"));
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const err =
        creation.kind === "file"
          ? await onCreateFile(creation.parentDir, trimmed)
          : await onCreateFolder(creation.parentDir, trimmed);
      if (err) {
        setErrorMessage(err);
      } else {
        cancelCreation();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const toggleDirectory = (path: string) => {
    const key = normalizePathKey(path);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  if (!folderPath) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-8 text-center">
        <p className="text-sm font-medium text-[var(--color-text)]">
          {t("sidebar.noFolderTitle")}
        </p>
        <p className="text-xs text-[var(--color-text-muted)]">{t("sidebar.noFolderHint")}</p>
        <button
          type="button"
          onClick={onOpenFolder}
          className="mt-1 inline-flex items-center gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] transition-colors hover:border-[var(--color-accent)] hover:bg-[var(--color-surface-hover)]"
        >
          <span>{t("sidebar.openFolder")}</span>
          <kbd className="font-mono text-[0.68rem] text-[var(--color-text-muted)]">
            {formatShortcut(SHORTCUTS.openFolder)}
          </kbd>
        </button>
      </div>
    );
  }

  const folderName = basename(folderPath) || folderPath;

  const renderNodes = (list: readonly FileNode[], depth: number) =>
    list.map((node) => {
      const key = normalizePathKey(node.path);
      if (node.isDirectory) {
        const isExpanded = expanded.has(key);
        return (
          <li key={node.path} role="treeitem" aria-expanded={isExpanded}>
            <div
              className="group flex items-center rounded-md pr-1 hover:bg-[var(--color-surface-hover)]"
              style={{ paddingLeft: `${depth * 14 + 6}px` }}
            >
              <button
                type="button"
                onClick={() => toggleDirectory(node.path)}
                aria-label={`${isExpanded ? t("sidebar.collapseFolder") : t("sidebar.expandFolder")}: ${node.name}`}
                className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left text-xs font-medium text-[var(--color-text)]"
                title={node.path}
              >
                <span
                  aria-hidden="true"
                  className="inline-block w-3 shrink-0 text-center text-[0.65rem] text-[var(--color-text-muted)]"
                >
                  {isExpanded ? "▾" : "▸"}
                </span>
                <span className="truncate">{node.name}</span>
              </button>
              <button
                type="button"
                onClick={() => startCreation("file", node.path)}
                aria-label={`${t("sidebar.createFileIn")}: ${node.name}`}
                title={t("sidebar.createFileIn")}
                className="rounded px-1 text-xs text-[var(--color-text-muted)] opacity-0 transition-opacity hover:bg-[var(--color-border)] hover:text-[var(--color-text)] focus:opacity-100 group-hover:opacity-100"
              >
                +
              </button>
            </div>
            {isExpanded && node.children && node.children.length > 0 && (
              <ul role="group" className="space-y-0.5">
                {renderNodes(node.children, depth + 1)}
              </ul>
            )}
          </li>
        );
      }

      const isActive = activeKey !== null && key === activeKey;
      return (
        <li key={node.path} role="treeitem" aria-selected={isActive}>
          <button
            type="button"
            onClick={() => onSelectFile(node.path)}
            aria-current={isActive ? "page" : undefined}
            title={node.path}
            style={{ paddingLeft: `${depth * 14 + 22}px` }}
            className={`flex w-full items-center truncate rounded-md py-1 pr-2 text-left text-xs transition-colors ${
              isActive
                ? "bg-[var(--color-accent-soft)] font-medium text-[var(--color-accent)]"
                : "text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
            }`}
          >
            <span className="truncate">{node.name}</span>
          </button>
        </li>
      );
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-1 border-b border-[var(--color-border)] px-3 py-2">
        <span
          className="min-w-0 flex-1 truncate text-xs font-semibold tracking-tight text-[var(--color-text)]"
          title={folderPath}
        >
          {folderName}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => startCreation("file", folderPath)}
            aria-label={t("sidebar.newFile")}
            title={t("sidebar.newFile")}
            className="rounded px-1.5 py-1 text-xs text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
          >
            +md
          </button>
          <button
            type="button"
            onClick={() => startCreation("folder", folderPath)}
            aria-label={t("sidebar.newFolder")}
            title={t("sidebar.newFolder")}
            className="rounded px-1.5 py-1 text-xs text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
          >
            +dir
          </button>
          <button
            type="button"
            onClick={onOpenFolder}
            aria-label={t("sidebar.changeFolder")}
            title={t("sidebar.changeFolder")}
            className="rounded px-1.5 py-1 text-xs text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
          >
            …
          </button>
        </div>
      </div>

      {creation && (
        <form
          onSubmit={handleSubmit}
          className="border-b border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2"
        >
          <div className="mb-1 flex items-center justify-between text-[0.7rem] text-[var(--color-text-muted)]">
            <span>
              {creation.kind === "file" ? t("sidebar.newFile") : t("sidebar.newFolder")}
              {normalizePathKey(creation.parentDir) !== normalizePathKey(folderPath)
                ? ` · ${basename(creation.parentDir)}`
                : ""}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <input
              ref={inputRef}
              type="text"
              value={draftName}
              onChange={(event) => {
                setDraftName(event.target.value);
                if (errorMessage) {
                  setErrorMessage(null);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  cancelCreation();
                }
              }}
              placeholder={
                creation.kind === "file"
                  ? t("sidebar.newFilePlaceholder")
                  : t("sidebar.newFolderPlaceholder")
              }
              aria-label={creation.kind === "file" ? t("sidebar.newFile") : t("sidebar.newFolder")}
              className="min-w-0 flex-1 rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1 text-xs text-[var(--color-text)] outline-none focus:border-[var(--color-accent)]"
            />
            <button
              type="submit"
              disabled={submitting}
              className="rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1 text-xs font-medium text-[var(--color-text)] hover:border-[var(--color-accent)] disabled:opacity-50"
            >
              {t("sidebar.createConfirm")}
            </button>
          </div>
          {errorMessage && (
            <p role="alert" className="mt-1 text-[0.7rem] text-[var(--color-danger)]">
              {errorMessage}
            </p>
          )}
        </form>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-2">
        {nodes.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-[var(--color-text-muted)]">
            {t("sidebar.emptyFolder")}
          </p>
        ) : (
          <ul role="tree" aria-label={t("sidebar.tabFiles")} className="space-y-0.5">
            {renderNodes(nodes, 0)}
          </ul>
        )}
      </div>
    </div>
  );
}
