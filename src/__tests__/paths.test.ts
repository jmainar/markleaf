import { describe, expect, it } from "vitest";
import {
  basename,
  dirname,
  isAbsolutePath,
  isExternalUrl,
  joinPath,
  normalizePathKey,
  normalizeSlashes,
  relativeToFolder,
  resolveAssetPath,
  resolveRelativePath,
  toAssetsRelativePath,
} from "../lib/paths";

describe("paths: detección de rutas", () => {
  it("reconoce rutas absolutas de Windows y POSIX", () => {
    expect(isAbsolutePath("C:\\Users\\Ana\\doc.md")).toBe(true);
    expect(isAbsolutePath("C:/Users/Ana/doc.md")).toBe(true);
    expect(isAbsolutePath("\\\\servidor\\recurso\\doc.md")).toBe(true);
    expect(isAbsolutePath("/home/ana/doc.md")).toBe(true);

    expect(isAbsolutePath("assets/doc.md")).toBe(false);
    expect(isAbsolutePath("doc.md")).toBe(false);
    expect(isAbsolutePath("")).toBe(false);
  });

  it("distingue URLs externas de rutas locales", () => {
    expect(isExternalUrl("https://ejemplo.com/foto.png")).toBe(true);
    expect(isExternalUrl("http://ejemplo.com/foto.png")).toBe(true);
    expect(isExternalUrl("data:image/png;base64,AAAA")).toBe(true);
    expect(isExternalUrl("asset://localhost/C:/foto.png")).toBe(true);
    expect(isExternalUrl("mailto:hola@ejemplo.com")).toBe(true);

    expect(isExternalUrl("C:\\Users\\Ana\\foto.png")).toBe(false);
    expect(isExternalUrl("D:/fotos/foto.png")).toBe(false);
    expect(isExternalUrl("assets/foto.png")).toBe(false);
    expect(isExternalUrl("foto.png")).toBe(false);
    expect(isExternalUrl("")).toBe(false);
  });

  it("normaliza separadores a /", () => {
    expect(normalizeSlashes("C:\\Users\\Ana\\Mis Notas\\doc.md")).toBe(
      "C:/Users/Ana/Mis Notas/doc.md",
    );
    expect(normalizeSlashes("assets/foto.png")).toBe("assets/foto.png");
  });
});

describe("paths: dirname y basename", () => {
  it("calcula el directorio conservando el estilo de la raíz", () => {
    expect(dirname("C:\\Users\\Ana\\Notas\\doc.md")).toBe("C:\\Users\\Ana\\Notas");
    expect(dirname("C:/Users/Ana/Notas/doc.md")).toBe("C:\\Users\\Ana\\Notas");
    expect(dirname("\\\\servidor\\recurso\\docs\\doc.md")).toBe("\\\\servidor\\recurso\\docs");
    expect(dirname("/home/ana/notas/doc.md")).toBe("/home/ana/notas");
    expect(dirname("/doc.md")).toBe("/");
    expect(dirname("C:\\doc.md")).toBe("C:\\");
    expect(dirname("docs/sub/doc.md")).toBe("docs/sub");
    expect(dirname("doc.md")).toBe("");
  });

  it("extrae el último segmento", () => {
    expect(basename("C:\\Users\\Ana\\Notas\\doc.md")).toBe("doc.md");
    expect(basename("C:/Users/Ana/Notas/")).toBe("Notas");
    expect(basename("/home/ana/doc.md")).toBe("doc.md");
    expect(basename("docs/sub/doc.md")).toBe("doc.md");
    expect(basename("doc.md")).toBe("doc.md");
  });
});

describe("paths: resolveRelativePath", () => {
  it("resuelve rutas relativas de Windows con espacios", () => {
    expect(
      resolveRelativePath("C:\\Users\\Ana María\\Mis Notas\\doc.md", "assets/imagen 1.png"),
    ).toBe("C:\\Users\\Ana María\\Mis Notas\\assets\\imagen 1.png");

    expect(
      resolveRelativePath("C:\\Users\\Ana\\Notas\\doc.md", "..\\imagenes\\foto.png"),
    ).toBe("C:\\Users\\Ana\\imagenes\\foto.png");
  });

  it("acepta separadores mezclados y normaliza . y ..", () => {
    expect(
      resolveRelativePath("C:/Users/Ana/Notas/doc.md", "assets\\sub/./foto.png"),
    ).toBe("C:\\Users\\Ana\\Notas\\assets\\sub\\foto.png");

    expect(
      resolveRelativePath("C:\\Users\\Ana\\tmp\\..\\doc.md", "a.png"),
    ).toBe("C:\\Users\\Ana\\a.png");
  });

  it("no sale de la raíz absoluta", () => {
    expect(resolveRelativePath("C:\\doc.md", "..\\..\\foto.png")).toBe("C:\\foto.png");
    expect(resolveRelativePath("/doc.md", "../../foto.png")).toBe("/foto.png");
  });

  it("resuelve rutas POSIX con espacios", () => {
    expect(
      resolveRelativePath("/home/ana/notas/doc.md", "../assets/foto 2.png"),
    ).toBe("/home/ana/assets/foto 2.png");

    expect(
      resolveRelativePath("/home/ana/notas/sub/doc.md", "./img/../assets/a.png"),
    ).toBe("/home/ana/notas/sub/assets/a.png");
  });

  it("resuelve rutas UNC", () => {
    expect(
      resolveRelativePath(
        "\\\\servidor\\recurso\\docs\\doc.md",
        "assets/foto.png",
      ),
    ).toBe("\\\\servidor\\recurso\\docs\\assets\\foto.png");
  });

  it("si la ruta relativa es absoluta, reemplaza a la base", () => {
    expect(resolveRelativePath("/home/ana/notas/doc.md", "/tmp/foto.png")).toBe(
      "/tmp/foto.png",
    );
    expect(
      resolveRelativePath("C:\\Users\\Ana\\Notas\\doc.md", "D:\\imgs\\foto.png"),
    ).toBe("D:\\imgs\\foto.png");
    expect(
      resolveRelativePath(
        "C:\\Users\\Ana\\Notas\\doc.md",
        "\\\\servidor\\recurso\\foto.png",
      ),
    ).toBe("\\\\servidor\\recurso\\foto.png");
  });

  it("funciona con bases relativas o sin carpeta", () => {
    expect(resolveRelativePath("docs/sub/doc.md", "../img.png")).toBe("docs/img.png");
    expect(resolveRelativePath("doc.md", "assets/a.png")).toBe("assets/a.png");
    expect(resolveRelativePath("docs/doc.md", "..")).toBe("");
    expect(resolveRelativePath("C:\\Users\\Ana\\doc.md", "")).toBe("C:\\Users\\Ana");
  });
});

describe("paths: resolveAssetPath", () => {
  it("resuelve imágenes locales relativas al documento", () => {
    expect(
      resolveAssetPath("C:\\Users\\Ana\\Notas\\doc.md", "assets/foto 1.png"),
    ).toBe("C:\\Users\\Ana\\Notas\\assets\\foto 1.png");

    expect(
      resolveAssetPath("/home/ana/notas/doc.md", "./assets/foto.png"),
    ).toBe("/home/ana/notas/assets/foto.png");
  });

  it("decodifica espacios y acentos codificados en la URL", () => {
    expect(
      resolveAssetPath("C:\\Users\\Ana\\Notas\\doc.md", "assets/foto%201.png"),
    ).toBe("C:\\Users\\Ana\\Notas\\assets\\foto 1.png");

    expect(
      resolveAssetPath("C:\\Users\\Ana\\Notas\\doc.md", "assets/caf%C3%A9.png"),
    ).toBe("C:\\Users\\Ana\\Notas\\assets\\café.png");

    // Porcentaje mal formado: se conserva literal, sin lanzar errores.
    expect(
      resolveAssetPath("C:\\Users\\Ana\\Notas\\doc.md", "assets/a%ZZ.png"),
    ).toBe("C:\\Users\\Ana\\Notas\\assets\\a%ZZ.png");
  });

  it("acepta destinos entre ángulos con espacios", () => {
    expect(
      resolveAssetPath("C:\\Users\\Ana\\Notas\\doc.md", "<assets/foto 2.png>"),
    ).toBe("C:\\Users\\Ana\\Notas\\assets\\foto 2.png");
  });

  it("mantiene las rutas absolutas locales", () => {
    expect(
      resolveAssetPath("C:\\Users\\Ana\\Notas\\doc.md", "D:\\imgs\\foto.png"),
    ).toBe("D:\\imgs\\foto.png");
    expect(resolveAssetPath("/home/ana/doc.md", "/tmp/foto.png")).toBe("/tmp/foto.png");
  });

  it("devuelve null para URLs externas o destinos vacíos", () => {
    expect(resolveAssetPath("C:\\notas\\doc.md", "https://ejemplo.com/foto.png")).toBeNull();
    expect(resolveAssetPath("C:\\notas\\doc.md", "http://ejemplo.com/foto.png")).toBeNull();
    expect(resolveAssetPath("C:\\notas\\doc.md", "data:image/png;base64,AAAA")).toBeNull();
    expect(resolveAssetPath("C:\\notas\\doc.md", "//cdn.ejemplo.com/foto.png")).toBeNull();
    expect(resolveAssetPath("C:\\notas\\doc.md", "   ")).toBeNull();
    expect(resolveAssetPath("C:\\notas\\doc.md", "<>")).toBeNull();
  });
});

describe("paths: assets/", () => {
  it("construye rutas relativas con / para Markdown", () => {
    expect(toAssetsRelativePath("imagen-20260102-030405.png")).toBe(
      "assets/imagen-20260102-030405.png",
    );
    expect(toAssetsRelativePath("C:\\notas\\assets\\imagen-20260102-030405.png")).toBe(
      "assets/imagen-20260102-030405.png",
    );
    expect(toAssetsRelativePath("assets\\imagen-20260102-030405.png")).toBe(
      "assets/imagen-20260102-030405.png",
    );
  });

  it("coincide con la resolución de un enlace Markdown generado", () => {
    const markdown = "C:\\Usuarios\\Ana María\\Mis Notas\\doc.md";
    const relative = toAssetsRelativePath("imagen-20260102-030405.png");
    expect(resolveAssetPath(markdown, relative)).toBe(
      "C:\\Usuarios\\Ana María\\Mis Notas\\assets\\imagen-20260102-030405.png",
    );
  });
});

describe("paths: joinPath, normalizePathKey y relativeToFolder", () => {
  it("une rutas respetando el separador de la carpeta base", () => {
    expect(joinPath("C:\\notas", "docs", "guia.md")).toBe("C:\\notas\\docs\\guia.md");
    expect(joinPath("/home/ana/notas", "guia.md")).toBe("/home/ana/notas/guia.md");
  });

  it("normaliza claves para deduplicar rutas Windows y POSIX", () => {
    expect(normalizePathKey("C:\\Notas\\Guía.md")).toBe(normalizePathKey("c:/notas/guía.md"));
    expect(normalizePathKey("/home/Ana/a.md")).not.toBe(normalizePathKey("/home/ana/a.md"));
  });

  it("calcula la ruta relativa a una carpeta abierta o null si está fuera", () => {
    expect(relativeToFolder("C:\\notas", "C:\\notas\\docs\\guia.md")).toBe("docs/guia.md");
    expect(relativeToFolder("C:\\notas", "c:/notas/a.md")).toBe("a.md");
    expect(relativeToFolder("C:\\notas", "D:\\otro\\a.md")).toBeNull();
    expect(relativeToFolder("/home/ana/notas", "/home/ana/notas/sub/doc.md")).toBe("sub/doc.md");
    expect(relativeToFolder("/home/ana/notas", "/home/ana/otro/doc.md")).toBeNull();
  });
});
