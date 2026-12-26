import { describe, expect, it } from "vitest";
import {
  SHORTCUTS,
  formatShortcut,
  isMacPlatform,
  isModKey,
  matchesShortcut,
  modKeyLabel,
  type ModifierState,
} from "../lib/shortcuts";

function keyEvent(overrides: Partial<ModifierState>): ModifierState {
  return {
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    key: "",
    ...overrides,
  };
}

describe("shortcuts", () => {
  it("detecta macOS a partir de la plataforma", () => {
    expect(isMacPlatform("MacIntel")).toBe(true);
    expect(isMacPlatform("iPhone")).toBe(true);
    expect(isMacPlatform("Win32")).toBe(false);
    expect(isMacPlatform("Linux x86_64")).toBe(false);
  });

  it("muestra Ctrl en Windows/Linux y Cmd en macOS", () => {
    expect(modKeyLabel(false)).toBe("Ctrl");
    expect(modKeyLabel(true)).toBe("Cmd");

    expect(formatShortcut("Mod+S", false)).toBe("Ctrl+S");
    expect(formatShortcut("Mod+S", true)).toBe("Cmd+S");
    expect(formatShortcut("Mod+Shift+S", false)).toBe("Ctrl+Shift+S");
    expect(formatShortcut("Mod+Shift+S", true)).toBe("Cmd+Shift+S");
    expect(formatShortcut(SHORTCUTS.toggleEditorMode, true)).toBe("Cmd+/");
    expect(formatShortcut(SHORTCUTS.openFolder, false)).toBe("Ctrl+Shift+O");
    expect(formatShortcut(SHORTCUTS.toggleSidebar, false)).toBe("Ctrl+Shift+B");
    expect(formatShortcut(SHORTCUTS.toggleSidebar, true)).toBe("Cmd+Shift+B");
    expect(formatShortcut(SHORTCUTS.settings, true)).toBe("Cmd+,");
    // `Mod+B` queda reservado para Negrita en el editor.
    expect(SHORTCUTS.toggleSidebar).not.toBe("Mod+B");
  });

  it("compara atajos con los modificadores exactos en Windows/Linux", () => {
    const ctrlS = keyEvent({ ctrlKey: true, key: "s" });
    expect(matchesShortcut(ctrlS, "Mod+S", false)).toBe(true);
    expect(matchesShortcut(ctrlS, "Mod+S", true)).toBe(false);
    expect(matchesShortcut(ctrlS, "Mod+Shift+S", false)).toBe(false);

    const metaS = keyEvent({ metaKey: true, key: "S" });
    expect(matchesShortcut(metaS, "Mod+S", false)).toBe(false);
    expect(matchesShortcut(metaS, "Mod+S", true)).toBe(true);
    expect(matchesShortcut(metaS, "Mod+S", false)).toBe(false);
  });

  it("exige que los modificadores no declarados estén libres", () => {
    const ctrlShiftS = keyEvent({ ctrlKey: true, shiftKey: true, key: "S" });
    expect(matchesShortcut(ctrlShiftS, "Mod+Shift+S", false)).toBe(true);
    expect(matchesShortcut(ctrlShiftS, "Mod+S", false)).toBe(false);
    expect(matchesShortcut(keyEvent({ ctrlKey: true, altKey: true, key: "s" }), "Mod+S", false)).toBe(
      false,
    );
    expect(matchesShortcut(keyEvent({ ctrlKey: true, key: "x" }), "Mod+S", false)).toBe(false);
  });

  it("detecta la tecla modificadora principal", () => {
    expect(isModKey(keyEvent({ ctrlKey: true }), false)).toBe(true);
    expect(isModKey(keyEvent({ metaKey: true }), false)).toBe(false);
    expect(isModKey(keyEvent({ metaKey: true }), true)).toBe(true);
    expect(isModKey(keyEvent({ ctrlKey: true }), true)).toBe(false);
  });
});
