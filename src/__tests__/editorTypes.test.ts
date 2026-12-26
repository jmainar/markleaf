import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  type DocumentState,
  type OutlineItem,
} from "../types/editor";

describe("tipos y ajustes por defecto del editor", () => {
  it("usa el tema del sistema y no tiene recientes al empezar", () => {
    expect(DEFAULT_SETTINGS.theme).toBe("system");
    expect(DEFAULT_SETTINGS.recentFiles).toEqual([]);
    expect(DEFAULT_SETTINGS.recentFolders).toEqual([]);
    expect(DEFAULT_SETTINGS.showStatusBar).toBe(true);
  });

  it("modela un documento sin guardar y un encabezado del esquema", () => {
    const document: DocumentState = {
      path: null,
      content: "# Hola",
      savedContent: "",
      dirty: true,
    };
    const heading: OutlineItem = { level: 1, text: "Hola", from: 0, to: 6 };

    expect(document.dirty).toBe(true);
    expect(heading.level).toBe(1);
  });
});
