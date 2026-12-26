import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { t } from "../i18n";
import { filterQuickOpenItems, type QuickOpenItem } from "../lib/quickOpen";

export interface QuickOpenModalProps {
  isOpen: boolean;
  items: readonly QuickOpenItem[];
  onSelect: (path: string) => void;
  onClose: () => void;
}

export function QuickOpenModal({ isOpen, items, onSelect, onClose }: QuickOpenModalProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const filtered = useMemo(() => filterQuickOpenItems(items, query), [items, query]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setQuery("");
    setSelectedIndex(0);
    // Enfocar al abrir el modal.
    inputRef.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const element = optionRefs.current[selectedIndex];
    if (element && typeof element.scrollIntoView === "function") {
      element.scrollIntoView({ block: "nearest" });
    }
  }, [isOpen, selectedIndex]);

  if (!isOpen) {
    return null;
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (filtered.length > 0) {
        setSelectedIndex((prev) => (prev + 1) % filtered.length);
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (filtered.length > 0) {
        setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
      }
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      const target = filtered[selectedIndex];
      if (target) {
        onSelect(target.path);
        onClose();
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--color-backdrop)] px-4 pt-[12vh]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("quickOpen.ariaLabel")}
        onKeyDown={handleKeyDown}
        className="w-full max-w-lg overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--color-shadow)]"
      >
        <div className="border-b border-[var(--color-border)] px-3.5 py-2.5">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("quickOpen.placeholder")}
            aria-label={t("quickOpen.ariaLabel")}
            className="w-full bg-transparent text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none"
          />
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-[var(--color-text-muted)]">
              {items.length === 0 ? t("quickOpen.emptyNoFiles") : t("quickOpen.emptyNoMatches")}
            </p>
          ) : (
            <ul role="listbox" aria-label={t("quickOpen.ariaLabel")} className="space-y-0.5">
              {filtered.map((item, index) => {
                const isSelected = index === selectedIndex;
                return (
                  <li key={item.path} role="presentation">
                    <button
                      ref={(node) => {
                        optionRefs.current[index] = node;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setSelectedIndex(index)}
                      onClick={() => {
                        onSelect(item.path);
                        onClose();
                      }}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                        isSelected
                          ? "bg-[var(--color-accent-soft)] text-[var(--color-text)]"
                          : "text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{item.name}</div>
                        <div className="truncate text-xs text-[var(--color-text-muted)]">
                          {item.displayPath}
                        </div>
                      </div>
                      <span className="shrink-0 rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-1.5 py-0.5 text-[0.65rem] text-[var(--color-text-muted)]">
                        {item.source === "recent"
                          ? t("quickOpen.sourceRecent")
                          : t("quickOpen.sourceFolder")}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-end gap-4 border-t border-[var(--color-border)] bg-[var(--color-bg)] px-3.5 py-2 text-[0.7rem] text-[var(--color-text-muted)]">
          <span>↑↓ {t("quickOpen.hintNavigate")}</span>
          <span>Enter {t("quickOpen.hintOpen")}</span>
          <span>Esc {t("quickOpen.hintClose")}</span>
        </div>
      </div>
    </div>
  );
}
