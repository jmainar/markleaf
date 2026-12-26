import { t } from "../i18n";
import type { OutlineItem } from "../types/editor";

export interface OutlinePanelProps {
  items: readonly OutlineItem[];
  activeIndex: number;
  onSelectItem: (item: OutlineItem) => void;
}

export function OutlinePanel({ items, activeIndex, onSelectItem }: OutlinePanelProps) {
  if (items.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center px-4 py-8 text-center">
        <p className="text-xs text-[var(--color-text-muted)]">{t("sidebar.emptyOutline")}</p>
      </div>
    );
  }

  return (
    <nav
      aria-label={t("sidebar.tabOutline")}
      className="min-h-0 flex-1 overflow-y-auto px-1.5 py-2"
    >
      <ul className="space-y-0.5">
        {items.map((item, index) => {
          const isActive = index === activeIndex;
          return (
            <li key={`${item.from}-${item.level}-${index}`}>
              <button
                type="button"
                onClick={() => onSelectItem(item)}
                aria-current={isActive ? "location" : undefined}
                title={item.text}
                style={{ paddingLeft: `${(item.level - 1) * 12 + 10}px` }}
                className={`flex w-full items-center rounded-md py-1 pr-2 text-left text-xs transition-colors ${
                  isActive
                    ? "bg-[var(--color-accent-soft)] font-medium text-[var(--color-accent)]"
                    : "text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                }`}
              >
                <span className="truncate">{item.text}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
