import { useEffect, useState } from "react";
import type { EditorView } from "@codemirror/view";
import {
  toggleBold,
  toggleHeading,
  toggleInlineCode,
  toggleItalic,
  toggleLink,
  toggleStrikethrough,
  type CommandTarget,
} from "../editor/commands";
import { t } from "../i18n";
import { formatShortcut } from "../lib/shortcuts";

export interface FloatingFormatMenuProps {
  view: EditorView | null;
  /** Contador que cambia cuando varía la selección o el documento. */
  selectionVersion: number;
}

interface MenuPosition {
  top: number;
  left: number;
}

function targetOf(view: EditorView): CommandTarget {
  return {
    state: view.state,
    dispatch: (transaction) => view.dispatch(transaction),
  };
}

function computePosition(view: EditorView): MenuPosition | null {
  const selection = view.state.selection.main;
  if (selection.empty) {
    return null;
  }

  const startCoords = view.coordsAtPos(selection.from);
  const endCoords = view.coordsAtPos(selection.to);

  if (startCoords && endCoords) {
    const editorRect = view.dom.getBoundingClientRect();
    const minTop = Math.min(startCoords.top, endCoords.top);
    const maxBottom = Math.max(startCoords.bottom, endCoords.bottom);

    // Ocultar si la selección salió completamente de la zona visible del editor.
    if (
      editorRect.height > 0 &&
      (maxBottom < editorRect.top || minTop > editorRect.bottom)
    ) {
      return null;
    }

    const centerX =
      startCoords.top === endCoords.top
        ? (startCoords.left + endCoords.right) / 2
        : startCoords.left + 80;

    const menuHalfWidth = 175;
    const viewportWidth = typeof window !== "undefined" ? window.innerWidth : 1024;
    const clampedLeft = Math.max(
      menuHalfWidth + 8,
      Math.min(centerX, viewportWidth - menuHalfWidth - 8),
    );

    const placeBelow = minTop < 64;
    const top = placeBelow ? maxBottom + 8 : minTop - 44;

    return { top: Math.max(8, top), left: clampedLeft };
  }

  // En entornos sin layout real (p. ej. jsdom en tests), el editor mide 0x0.
  const rect = view.dom.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    return { top: 48, left: 200 };
  }

  return null;
}

export function FloatingFormatMenu({ view, selectionVersion }: FloatingFormatMenuProps) {
  const [position, setPosition] = useState<MenuPosition | null>(null);

  useEffect(() => {
    if (!view) {
      setPosition(null);
      return;
    }

    const update = () => {
      setPosition(computePosition(view));
    };

    update();

    const scrollDom = view.scrollDOM;
    scrollDom.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update, { passive: true });

    return () => {
      scrollDom.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [view, selectionVersion]);

  if (!view || !position) {
    return null;
  }

  const runAction = (action: (target: CommandTarget) => boolean) => {
    action(targetOf(view));
    view.focus();
    setPosition(computePosition(view));
  };

  const buttonClass =
    "rounded px-2 py-1 text-xs text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-hover)]";

  return (
    <div
      role="toolbar"
      aria-label={t("floatingMenu.ariaLabel")}
      style={{
        top: `${position.top}px`,
        left: `${position.left}px`,
        transform: "translateX(-50%)",
      }}
      className="fixed z-40 flex items-center gap-0.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-[var(--color-shadow)]"
    >
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleBold)}
        aria-label={t("editor.formatBold")}
        title={`${t("editor.formatBold")} (${formatShortcut("Mod+B")})`}
        className={`${buttonClass} font-bold`}
      >
        B
      </button>
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleItalic)}
        aria-label={t("editor.formatItalic")}
        title={`${t("editor.formatItalic")} (${formatShortcut("Mod+I")})`}
        className={`${buttonClass} italic`}
      >
        I
      </button>
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleStrikethrough)}
        aria-label={t("editor.formatStrikethrough")}
        title={`${t("editor.formatStrikethrough")} (${formatShortcut("Mod+Shift+X")})`}
        className={`${buttonClass} line-through`}
      >
        S
      </button>
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleInlineCode)}
        aria-label={t("editor.formatCode")}
        title={`${t("editor.formatCode")} (${formatShortcut("Mod+E")})`}
        className={`${buttonClass} font-mono`}
      >
        {"</>"}
      </button>
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction(toggleLink)}
        aria-label={t("editor.formatLink")}
        title={`${t("editor.formatLink")} (${formatShortcut("Mod+K")})`}
        className={buttonClass}
      >
        {t("editor.formatLink")}
      </button>

      <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-[var(--color-border)]" />

      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction((target) => toggleHeading(target, 1))}
        aria-label={t("floatingMenu.heading1")}
        title={`${t("floatingMenu.heading1")} (${formatShortcut("Mod+Alt+1")})`}
        className={`${buttonClass} font-semibold`}
      >
        H1
      </button>
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction((target) => toggleHeading(target, 2))}
        aria-label={t("floatingMenu.heading2")}
        title={`${t("floatingMenu.heading2")} (${formatShortcut("Mod+Alt+2")})`}
        className={`${buttonClass} font-semibold`}
      >
        H2
      </button>
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => runAction((target) => toggleHeading(target, 3))}
        aria-label={t("floatingMenu.heading3")}
        title={`${t("floatingMenu.heading3")} (${formatShortcut("Mod+Alt+3")})`}
        className={`${buttonClass} font-semibold`}
      >
        H3
      </button>
    </div>
  );
}
