/**
 * Atajos de teclado multiplataforma de markleaf.
 *
 * Los atajos se declaran con `Mod`, que se traduce a `Ctrl` en Windows/Linux y
 * a `Cmd` (Meta) en macOS. Los helpers son puros para poder probarlos con Vitest.
 */

export const SHORTCUTS = {
  save: "Mod+S",
  saveAs: "Mod+Shift+S",
  newFile: "Mod+N",
  openFile: "Mod+O",
  openFolder: "Mod+Shift+O",
  quickOpen: "Mod+P",
  toggleSidebar: "Mod+Shift+B",
  toggleEditorMode: "Mod+/",
  find: "Mod+F",
  replace: "Mod+H",
  settings: "Mod+,",
} as const;

export type ShortcutAction = keyof typeof SHORTCUTS;
export type ShortcutDefinition = (typeof SHORTCUTS)[ShortcutAction];

/** Campos mínimos de un evento de teclado que necesitan los helpers. */
export interface ModifierState {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  key: string;
}

interface ParsedShortcut {
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

function platformString(): string {
  if (typeof navigator === "undefined") {
    return "";
  }
  return navigator.platform || navigator.userAgent || "";
}

/** Detecta macOS/iOS a partir de una cadena de plataforma (o de `navigator`). */
export function isMacPlatform(platform: string = platformString()): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/** `true` si la app se está ejecutando en macOS/iOS. */
export const isMac: boolean = isMacPlatform();

/** Etiqueta visible de la tecla modificadora principal. */
export function modKeyLabel(mac: boolean = isMac): "Cmd" | "Ctrl" {
  return mac ? "Cmd" : "Ctrl";
}

function parseShortcut(shortcut: string, mac: boolean): ParsedShortcut {
  const parsed: ParsedShortcut = {
    ctrl: false,
    meta: false,
    alt: false,
    shift: false,
    key: "",
  };

  for (const part of shortcut.split("+")) {
    const token = part.trim();
    if (token.length === 0) {
      continue;
    }
    switch (token.toLowerCase()) {
      case "mod":
        if (mac) {
          parsed.meta = true;
        } else {
          parsed.ctrl = true;
        }
        break;
      case "ctrl":
      case "control":
        parsed.ctrl = true;
        break;
      case "cmd":
      case "command":
      case "meta":
        parsed.meta = true;
        break;
      case "alt":
      case "option":
        parsed.alt = true;
        break;
      case "shift":
        parsed.shift = true;
        break;
      default:
        parsed.key = token;
        break;
    }
  }

  return parsed;
}

/** Formatea un atajo para mostrarlo en la UI: `Mod+S` → `Ctrl+S` o `Cmd+S`. */
export function formatShortcut(shortcut: string, mac: boolean = isMac): string {
  const parsed = parseShortcut(shortcut, mac);
  const parts: string[] = [];

  if (parsed.ctrl) {
    parts.push("Ctrl");
  }
  if (parsed.meta) {
    parts.push(mac ? "Cmd" : "Meta");
  }
  if (parsed.alt) {
    parts.push(mac ? "Option" : "Alt");
  }
  if (parsed.shift) {
    parts.push("Shift");
  }
  if (parsed.key.length > 0) {
    parts.push(parsed.key.length === 1 ? parsed.key.toUpperCase() : parsed.key);
  }

  return parts.join("+");
}

/**
 * `true` si el evento corresponde exactamente al atajo indicado (incluidos los
 * modificadores que NO deben estar pulsados).
 */
export function matchesShortcut(
  event: ModifierState,
  shortcut: string,
  mac: boolean = isMac,
): boolean {
  const parsed = parseShortcut(shortcut, mac);
  if (parsed.key.length === 0) {
    return false;
  }

  return (
    event.ctrlKey === parsed.ctrl &&
    event.metaKey === parsed.meta &&
    event.altKey === parsed.alt &&
    event.shiftKey === parsed.shift &&
    event.key.toLowerCase() === parsed.key.toLowerCase()
  );
}

/** `true` si el evento lleva pulsada la tecla principal (`Ctrl` o `Cmd`). */
export function isModKey(
  event: Pick<ModifierState, "ctrlKey" | "metaKey">,
  mac: boolean = isMac,
): boolean {
  return mac ? event.metaKey : event.ctrlKey;
}
