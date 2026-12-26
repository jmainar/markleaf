import { t } from "../i18n";
import type { FileNode, OutlineItem } from "../types/editor";
import { FileTree } from "./FileTree";
import { OutlinePanel } from "./OutlinePanel";

export type SidebarTab = "files" | "outline";

export interface SidebarProps {
  isOpen: boolean;
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  folderPath: string | null;
  nodes: readonly FileNode[];
  activeFilePath: string | null;
  onOpenFolder: () => void;
  onSelectFile: (path: string) => void;
  onCreateFile: (parentDir: string, name: string) => Promise<string | null>;
  onCreateFolder: (parentDir: string, name: string) => Promise<string | null>;
  outlineItems: readonly OutlineItem[];
  activeOutlineIndex: number;
  onSelectOutlineItem: (item: OutlineItem) => void;
}

export function Sidebar({
  isOpen,
  activeTab,
  onTabChange,
  folderPath,
  nodes,
  activeFilePath,
  onOpenFolder,
  onSelectFile,
  onCreateFile,
  onCreateFolder,
  outlineItems,
  activeOutlineIndex,
  onSelectOutlineItem,
}: SidebarProps) {
  if (!isOpen) {
    return null;
  }

  return (
    <aside
      aria-label={t("sidebar.ariaLabel")}
      className="flex w-64 shrink-0 flex-col border-r border-[var(--color-border)] bg-[var(--color-surface)]"
    >
      <div
        role="tablist"
        aria-label={t("sidebar.ariaLabel")}
        className="grid grid-cols-2 border-b border-[var(--color-border)] p-1 text-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "files"}
          onClick={() => onTabChange("files")}
          className={`rounded-md py-1.5 font-medium transition-colors ${
            activeTab === "files"
              ? "bg-[var(--color-bg)] text-[var(--color-text)] shadow-xs"
              : "text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
          }`}
        >
          {t("sidebar.tabFiles")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "outline"}
          onClick={() => onTabChange("outline")}
          className={`rounded-md py-1.5 font-medium transition-colors ${
            activeTab === "outline"
              ? "bg-[var(--color-bg)] text-[var(--color-text)] shadow-xs"
              : "text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
          }`}
        >
          {t("sidebar.tabOutline")}
        </button>
      </div>

      {activeTab === "files" ? (
        <FileTree
          folderPath={folderPath}
          nodes={nodes}
          activeFilePath={activeFilePath}
          onOpenFolder={onOpenFolder}
          onSelectFile={onSelectFile}
          onCreateFile={onCreateFile}
          onCreateFolder={onCreateFolder}
        />
      ) : (
        <OutlinePanel
          items={outlineItems}
          activeIndex={activeOutlineIndex}
          onSelectItem={onSelectOutlineItem}
        />
      )}
    </aside>
  );
}
