import { useEffect } from "react";
import { t } from "../i18n";
import {
  DEFAULT_SETTINGS,
  type FontFamilyPreference,
  type Settings,
  type ThemePreference,
} from "../types/editor";

export interface SettingsModalProps {
  isOpen: boolean;
  settings: Settings;
  onChange: (next: Settings) => void;
  onClose: () => void;
}

export const FONT_SIZE_MIN = 12;
export const FONT_SIZE_MAX = 24;
export const LINE_WIDTH_MIN = 520;
export const LINE_WIDTH_MAX = 1200;
export const LINE_WIDTH_STEP = 20;

const THEME_OPTIONS: readonly { value: ThemePreference; labelKey: "settings.themeSystem" | "settings.themeLight" | "settings.themeDark" }[] = [
  { value: "system", labelKey: "settings.themeSystem" },
  { value: "light", labelKey: "settings.themeLight" },
  { value: "dark", labelKey: "settings.themeDark" },
];

const FONT_OPTIONS: readonly { value: FontFamilyPreference; labelKey: "settings.fontSans" | "settings.fontSerif" | "settings.fontMono" }[] = [
  { value: "sans", labelKey: "settings.fontSans" },
  { value: "serif", labelKey: "settings.fontSerif" },
  { value: "mono", labelKey: "settings.fontMono" },
];

export function SettingsModal({ isOpen, settings, onChange, onClose }: SettingsModalProps) {
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const update = (patch: Partial<Settings>) => {
    onChange({ ...settings, ...patch });
  };

  const resetVisualPreferences = () => {
    onChange({
      ...settings,
      theme: DEFAULT_SETTINGS.theme,
      fontFamily: DEFAULT_SETTINGS.fontFamily,
      fontSize: DEFAULT_SETTINGS.fontSize,
      lineWidth: DEFAULT_SETTINGS.lineWidth,
      showStatusBar: DEFAULT_SETTINGS.showStatusBar,
      showToolbar: DEFAULT_SETTINGS.showToolbar,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-backdrop)] px-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="w-full max-w-md rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--color-shadow)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-3.5">
          <h2 id="settings-modal-title" className="text-sm font-semibold text-[var(--color-text)]">
            {t("settings.title")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("settings.close")}
            className="rounded-md px-2 py-1 text-sm text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
          >
            ×
          </button>
        </div>

        <div className="space-y-5 px-5 py-4 text-sm">
          {/* Tema */}
          <div>
            <span className="mb-2 block text-xs font-medium text-[var(--color-text-muted)]">
              {t("settings.themeLabel")}
            </span>
            <div role="radiogroup" aria-label={t("settings.themeLabel")} className="grid grid-cols-3 gap-1.5">
              {THEME_OPTIONS.map((option) => {
                const selected = settings.theme === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => update({ theme: option.value })}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      selected
                        ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                        : "border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                    }`}
                  >
                    {t(option.labelKey)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tipografía */}
          <div>
            <span className="mb-2 block text-xs font-medium text-[var(--color-text-muted)]">
              {t("settings.fontFamilyLabel")}
            </span>
            <div role="radiogroup" aria-label={t("settings.fontFamilyLabel")} className="grid grid-cols-3 gap-1.5">
              {FONT_OPTIONS.map((option) => {
                const selected = settings.fontFamily === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => update({ fontFamily: option.value })}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      selected
                        ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                        : "border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                    }`}
                  >
                    {t(option.labelKey)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tamaño de fuente */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <label htmlFor="settings-font-size" className="font-medium text-[var(--color-text-muted)]">
                {t("settings.fontSizeLabel")}
              </label>
              <span className="font-mono text-[var(--color-text)]">{settings.fontSize} px</span>
            </div>
            <input
              id="settings-font-size"
              type="range"
              min={FONT_SIZE_MIN}
              max={FONT_SIZE_MAX}
              step={1}
              value={settings.fontSize}
              onChange={(event) => update({ fontSize: Number(event.target.value) })}
              className="w-full accent-[var(--color-accent)]"
            />
          </div>

          {/* Ancho máximo de lectura */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <label htmlFor="settings-line-width" className="font-medium text-[var(--color-text-muted)]">
                {t("settings.lineWidthLabel")}
              </label>
              <span className="font-mono text-[var(--color-text)]">{settings.lineWidth} px</span>
            </div>
            <input
              id="settings-line-width"
              type="range"
              min={LINE_WIDTH_MIN}
              max={LINE_WIDTH_MAX}
              step={LINE_WIDTH_STEP}
              value={settings.lineWidth}
              onChange={(event) => update({ lineWidth: Number(event.target.value) })}
              className="w-full accent-[var(--color-accent)]"
            />
          </div>

          {/* Barra de formato WYSIWYG */}
          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5">
            <span className="space-y-0.5">
              <span className="block text-xs font-medium text-[var(--color-text)]">
                {t("settings.showToolbarLabel")}
              </span>
              <span className="block text-[0.7rem] text-[var(--color-text-muted)]">
                {t("settings.showToolbarHint")}
              </span>
            </span>
            <input
              type="checkbox"
              aria-label={t("settings.showToolbarLabel")}
              checked={settings.showToolbar}
              onChange={(event) => update({ showToolbar: event.target.checked })}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
            />
          </label>

          {/* Barra de estado */}
          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5">
            <span className="space-y-0.5">
              <span className="block text-xs font-medium text-[var(--color-text)]">
                {t("settings.showStatusBarLabel")}
              </span>
              <span className="block text-[0.7rem] text-[var(--color-text-muted)]">
                {t("settings.showStatusBarHint")}
              </span>
            </span>
            <input
              type="checkbox"
              aria-label={t("settings.showStatusBarLabel")}
              checked={settings.showStatusBar}
              onChange={(event) => update({ showStatusBar: event.target.checked })}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
            />
          </label>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--color-border)] bg-[var(--color-bg)] px-5 py-3">
          <button
            type="button"
            onClick={resetVisualPreferences}
            className="text-xs text-[var(--color-text-muted)] transition-colors hover:text-[var(--color-text)]"
          >
            {t("settings.reset")}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] transition-colors hover:border-[var(--color-accent)]"
          >
            {t("common.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
