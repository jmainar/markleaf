import { describe, expect, it } from "vitest";
import { defaultLocale, dictionaries, t, type MessageKey } from "../i18n";
import { es } from "../i18n/es";

describe("i18n", () => {
  it("expone el español como idioma por defecto", () => {
    expect(defaultLocale).toBe("es");
    expect(dictionaries.es).toBe(es);
  });

  it("resuelve claves anidadas con notación de punto", () => {
    expect(t("app.name")).toBe("markleaf");
    expect(t("editor.modeLive")).toBe(es.editor.modeLive);
    expect(t("common.loading")).toBe("Cargando…");
  });

  it("devuelve la propia clave si el texto no existe", () => {
    expect(t("editor.inexistente" as MessageKey)).toBe("editor.inexistente");
  });
});
