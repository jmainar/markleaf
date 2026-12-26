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
    expect(t("shell.headline")).toBe(es.shell.headline);
    expect(t("common.loading")).toBe("Cargando…");
  });

  it("devuelve la propia clave si el texto no existe", () => {
    expect(t("shell.inexistente" as MessageKey)).toBe("shell.inexistente");
  });
});
