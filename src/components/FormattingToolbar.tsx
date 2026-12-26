import { useEffect, useMemo, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import {
  getActiveFormatState,
  insertHorizontalRule,
  insertTable,
  runRedo,
  runUndo,
  setParagraph,
  setTableColumnAlignment,
  toggleBlockquote,
  toggleBold,
  toggleBulletList,
  toggleCodeBlock,
  toggleHeading,
  toggleInlineCode,
  toggleItalic,
  toggleLink,
  toggleOrderedList,
  toggleStrikethrough,
  toggleTaskList,
  type ActiveFormatState,
  type CommandTarget,
} from "../editor/commands";
import { t } from "../i18n";
import { formatShortcut } from "../lib/shortcuts";

export interface FormattingToolbarProps {
  visible: boolean;
  view: EditorView | null;
  /** Contador que cambia cuando varía la selección o el documento. */
  selectionVersion: number;
  onInsertImage: () => void;
}

const DEFAULT_ACTIVE_STATE: ActiveFormatState = {
  headingLevel: 0,
  bold: false,
  italic: false,
  strikethrough: false,
  inlineCode: false,
  link: false,
  bulletList: false,
  orderedList: false,
  taskList: false,
  blockquote: false,
  codeBlock: false,
  inTable: false,
  tableAlignment: null,
  canUndo: false,
  canRedo: false,
};

const TABLE_ROWS_OPTIONS = [2, 3, 4, 5, 6] as const;
const TABLE_COLS_OPTIONS = [1, 2, 3, 4, 5, 6] as const;

function targetOf(view: EditorView): CommandTarget {
  return {
    state: view.state,
    dispatch: (transaction) => view.dispatch(transaction),
  };
}

function UndoIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 5 3.5 8.5 7 12" />
      <path d="M4 8.5h7.5a4.5 4.5 0 0 1 0 9H9" />
    </svg>
  );
}

function RedoIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13 5 16.5 8.5 13 12" />
      <path d="M16 8.5H8.5a4.5 4.5 0 0 0 0 9H11" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8.5 11.5 11.5 8.5" />
      <path d="M7 13a3 3 0 0 1 0-4.24l1.5-1.5a3 3 0 0 1 4.24 0" />
      <path d="M13 7a3 3 0 0 1 0 4.24l-1.5 1.5a3 3 0 0 1-4.24 0" />
    </svg>
  );
}

function BulletListIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="4" cy="5.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="10" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="14.5" r="1" fill="currentColor" stroke="none" />
      <path d="M7.5 5.5h9M7.5 10h9M7.5 14.5h9" />
    </svg>
  );
}

function OrderedListIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 5.5h1.5v3M3.5 8.5h2M3.5 12.5c.3-.5 1-.7 1.5-.3.5.3.4 1-.1 1.4L3.5 15h2" />
      <path d="M8 5.5h8.5M8 10h8.5M8 14.5h8.5" />
    </svg>
  );
}

function TaskListIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="4.5" height="4.5" rx="1" />
      <path d="m4.2 6.3.9.9 1.6-1.8" />
      <rect x="3" y="11.5" width="4.5" height="4.5" rx="1" />
      <path d="M10 6.25h7M10 13.75h7" />
    </svg>
  );
}

function QuoteIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.5 5v10" />
      <path d="M8.5 7h8M8.5 10h6.5M8.5 13h5" />
    </svg>
  );
}

function CodeBlockIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
      <path d="M8 8 6 10l2 2M12 8l2 2-2 2" />
    </svg>
  );
}

function HorizontalRuleIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M3 10h14" />
    </svg>
  );
}

function TableIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="3.5" width="15" height="13" rx="1.5" />
      <path d="M2.5 8h15M2.5 12.25h15M7.5 3.5v13M12.5 3.5v13" />
    </svg>
  );
}

function AlignLeftIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <path d="M3.5 5.5h13M3.5 10h9M3.5 14.5h11.5" />
    </svg>
  );
}

function AlignCenterIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <path d="M3.5 5.5h13M5.5 10h9M4.25 14.5h11.5" />
    </svg>
  );
}

function AlignRightIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <path d="M3.5 5.5h13M7.5 10h9M5 14.5h11.5" />
    </svg>
  );
}

function ImageIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
      <circle cx="7" cy="7.5" r="1.25" />
      <path d="m3.5 14.5 4-4 3 3 2.5-2.5 3.5 3.5" />
    </svg>
  );
}

export function FormattingToolbar({
  visible,
  view,
  selectionVersion,
  onInsertImage,
}: FormattingToolbarProps) {
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [hoverSize, setHoverSize] = useState<{ rows: number; cols: number }>({
    rows: 3,
    cols: 3,
  });
  const tablePickerRef = useRef<HTMLDivElement>(null);

  const active = useMemo<ActiveFormatState>(() => {
    if (!view) {
      return DEFAULT_ACTIVE_STATE;
    }
    return getActiveFormatState(view.state);
    // `selectionVersion` fuerza el recálculo cuando cambia el documento o la selección.
  }, [view, selectionVersion]);

  useEffect(() => {
    if (!tablePickerOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (
        tablePickerRef.current &&
        !tablePickerRef.current.contains(event.target as Node)
      ) {
        setTablePickerOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTablePickerOpen(false);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [tablePickerOpen]);

  if (!visible) {
    return null;
  }

  const runAction = (action: (target: CommandTarget) => boolean) => {
    if (!view) {
      return;
    }
    action(targetOf(view));
    view.focus();
  };

  const handleHeadingChange = (rawValue: string) => {
    if (!view) {
      return;
    }
    const level = Number(rawValue);
    if (level === 0) {
      setParagraph(targetOf(view));
    } else if (level >= 1 && level <= 6 && level !== active.headingLevel) {
      toggleHeading(targetOf(view), level);
    }
    view.focus();
  };

  const handlePickTable = (rows: number, cols: number) => {
    setTablePickerOpen(false);
    if (!view) {
      return;
    }
    insertTable(targetOf(view), rows, cols);
    view.focus();
  };

  const buttonClass = (isActive = false) =>
    `inline-flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
      isActive
        ? "bg-[var(--color-accent-soft)] font-medium text-[var(--color-accent)]"
        : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] disabled:hover:bg-transparent disabled:hover:text-[var(--color-text-muted)]"
    }`;

  const alignTitle = (label: string) =>
    active.inTable ? label : `${label} (${t("toolbar.alignTableOnlyHint")})`;

  const divider = (
    <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-[var(--color-border)]" />
  );

  return (
    <div
      role="toolbar"
      aria-label={t("toolbar.ariaLabel")}
      className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5"
    >
      {/* Deshacer / Rehacer */}
      <button
        type="button"
        disabled={!view || !active.canUndo}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (view) {
            runUndo(view);
            view.focus();
          }
        }}
        aria-label={t("toolbar.undo")}
        title={`${t("toolbar.undo")} (${formatShortcut("Mod+Z")})`}
        className={buttonClass(false)}
      >
        <UndoIcon />
      </button>
      <button
        type="button"
        disabled={!view || !active.canRedo}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (view) {
            runRedo(view);
            view.focus();
          }
        }}
        aria-label={t("toolbar.redo")}
        title={`${t("toolbar.redo")} (${formatShortcut("Mod+Shift+Z")})`}
        className={buttonClass(false)}
      >
        <RedoIcon />
      </button>

      {divider}

      {/* Selector de estilo de bloque (Párrafo / H1–H6) */}
      <select
        aria-label={t("toolbar.blockStyle")}
        title={t("toolbar.blockStyle")}
        value={String(active.headingLevel)}
        disabled={!view}
        onChange={(event) => handleHeadingChange(event.target.value)}
        className="h-7 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-2 text-xs text-[var(--color-text)] outline-none transition-colors hover:border-[var(--color-accent)] focus:border-[var(--color-accent)]"
      >
        <option value="0">{t("toolbar.paragraph")}</option>
        <option value="1">{t("toolbar.heading1")}</option>
        <option value="2">{t("toolbar.heading2")}</option>
        <option value="3">{t("toolbar.heading3")}</option>
        <option value="4">{t("toolbar.heading4")}</option>
        <option value="5">{t("toolbar.heading5")}</option>
        <option value="6">{t("toolbar.heading6")}</option>
      </select>

      {divider}

      {/* Estilos inline */}
      <button
        type="button"
        disabled={!view}
        aria-pressed={active.bold}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleBold)}
        aria-label={t("editor.formatBold")}
        title={`${t("editor.formatBold")} (${formatShortcut("Mod+B")})`}
        className={`${buttonClass(active.bold)} font-bold`}
      >
        B
      </button>
      <button
        type="button"
        disabled={!view}
        aria-pressed={active.italic}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleItalic)}
        aria-label={t("editor.formatItalic")}
        title={`${t("editor.formatItalic")} (${formatShortcut("Mod+I")})`}
        className={`${buttonClass(active.italic)} italic`}
      >
        I
      </button>
      <button
        type="button"
        disabled={!view}
        aria-pressed={active.strikethrough}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleStrikethrough)}
        aria-label={t("editor.formatStrikethrough")}
        title={`${t("editor.formatStrikethrough")} (${formatShortcut("Mod+Shift+X")})`}
        className={`${buttonClass(active.strikethrough)} line-through`}
      >
        S
      </button>
      <button
        type="button"
        disabled={!view}
        aria-pressed={active.inlineCode}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleInlineCode)}
        aria-label={t("editor.formatCode")}
        title={`${t("editor.formatCode")} (${formatShortcut("Mod+E")})`}
        className={`${buttonClass(active.inlineCode)} font-mono`}
      >
        {"</>"}
      </button>
      <button
        type="button"
        disabled={!view}
        aria-pressed={active.link}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleLink)}
        aria-label={t("editor.formatLink")}
        title={`${t("editor.formatLink")} (${formatShortcut("Mod+K")})`}
        className={buttonClass(active.link)}
      >
        <LinkIcon />
      </button>

      {divider}

      {/* Bloques de estructura */}
      <button
        type="button"
        disabled={!view}
        aria-pressed={active.bulletList}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleBulletList)}
        aria-label={t("toolbar.bulletList")}
        title={t("toolbar.bulletList")}
        className={buttonClass(active.bulletList)}
      >
        <BulletListIcon />
      </button>
      <button
        type="button"
        disabled={!view}
        aria-pressed={active.orderedList}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleOrderedList)}
        aria-label={t("toolbar.orderedList")}
        title={t("toolbar.orderedList")}
        className={buttonClass(active.orderedList)}
      >
        <OrderedListIcon />
      </button>
      <button
        type="button"
        disabled={!view}
        aria-pressed={active.taskList}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleTaskList)}
        aria-label={t("toolbar.taskList")}
        title={t("toolbar.taskList")}
        className={buttonClass(active.taskList)}
      >
        <TaskListIcon />
      </button>
      <button
        type="button"
        disabled={!view}
        aria-pressed={active.blockquote}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleBlockquote)}
        aria-label={t("toolbar.blockquote")}
        title={t("toolbar.blockquote")}
        className={buttonClass(active.blockquote)}
      >
        <QuoteIcon />
      </button>
      <button
        type="button"
        disabled={!view}
        aria-pressed={active.codeBlock}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleCodeBlock)}
        aria-label={t("toolbar.codeBlock")}
        title={t("toolbar.codeBlock")}
        className={buttonClass(active.codeBlock)}
      >
        <CodeBlockIcon />
      </button>
      <button
        type="button"
        disabled={!view}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(insertHorizontalRule)}
        aria-label={t("toolbar.horizontalRule")}
        title={t("toolbar.horizontalRule")}
        className={buttonClass(false)}
      >
        <HorizontalRuleIcon />
      </button>

      {divider}

      {/* Insertar tabla con selector visual de dimensiones */}
      <div ref={tablePickerRef} className="relative">
        <button
          type="button"
          disabled={!view}
          aria-expanded={tablePickerOpen}
          aria-haspopup="true"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setHoverSize({ rows: 3, cols: 3 });
            setTablePickerOpen((open) => !open);
          }}
          aria-label={t("toolbar.insertTable")}
          title={t("toolbar.insertTable")}
          className={buttonClass(tablePickerOpen)}
        >
          <TableIcon />
        </button>

        {tablePickerOpen && (
          <div
            role="dialog"
            aria-label={t("toolbar.tablePickerLabel")}
            className="absolute left-0 top-full z-40 mt-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 shadow-[var(--color-shadow)]"
          >
            <div className="mb-2 flex items-center justify-between gap-2 text-[0.7rem] text-[var(--color-text-muted)]">
              <span className="font-medium text-[var(--color-text)]">
                {hoverSize.rows} × {hoverSize.cols}
              </span>
              <span>{t("toolbar.tableSizeHint")}</span>
            </div>
            <div className="grid grid-cols-6 gap-1">
              {TABLE_ROWS_OPTIONS.map((rows) =>
                TABLE_COLS_OPTIONS.map((cols) => {
                  const highlighted = rows <= hoverSize.rows && cols <= hoverSize.cols;
                  return (
                    <button
                      key={`${rows}x${cols}`}
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setHoverSize({ rows, cols })}
                      onFocus={() => setHoverSize({ rows, cols })}
                      onClick={() => handlePickTable(rows, cols)}
                      aria-label={`${rows} × ${cols}`}
                      className={`h-5 w-5 rounded border transition-colors ${
                        highlighted
                          ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)]"
                          : "border-[var(--color-border)] bg-[var(--color-bg)] hover:border-[var(--color-accent)]"
                      }`}
                    />
                  );
                }),
              )}
            </div>
          </div>
        )}
      </div>

      {/* Alineación de columna en tablas GFM (100% Markdown puro) */}
      <button
        type="button"
        disabled={!view || !active.inTable}
        aria-pressed={active.inTable && active.tableAlignment === "left"}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction((target) => setTableColumnAlignment(target, "left"))}
        aria-label={t("toolbar.alignLeft")}
        title={alignTitle(t("toolbar.alignLeft"))}
        className={buttonClass(active.inTable && active.tableAlignment === "left")}
      >
        <AlignLeftIcon />
      </button>
      <button
        type="button"
        disabled={!view || !active.inTable}
        aria-pressed={active.inTable && active.tableAlignment === "center"}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction((target) => setTableColumnAlignment(target, "center"))}
        aria-label={t("toolbar.alignCenter")}
        title={alignTitle(t("toolbar.alignCenter"))}
        className={buttonClass(active.inTable && active.tableAlignment === "center")}
      >
        <AlignCenterIcon />
      </button>
      <button
        type="button"
        disabled={!view || !active.inTable}
        aria-pressed={active.inTable && active.tableAlignment === "right"}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction((target) => setTableColumnAlignment(target, "right"))}
        aria-label={t("toolbar.alignRight")}
        title={alignTitle(t("toolbar.alignRight"))}
        className={buttonClass(active.inTable && active.tableAlignment === "right")}
      >
        <AlignRightIcon />
      </button>

      {/* Insertar imagen */}
      <button
        type="button"
        disabled={!view}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onInsertImage}
        aria-label={t("toolbar.insertImage")}
        title={t("toolbar.insertImage")}
        className={buttonClass(false)}
      >
        <ImageIcon />
      </button>
    </div>
  );
}
