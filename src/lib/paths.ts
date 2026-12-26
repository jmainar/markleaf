/**
 * Utilidades puras de rutas para markleaf.
 *
 * No dependen de Node ni de Tauri, por lo que funcionan igual en el webview y
 * en Vitest. Convención de salida:
 * - Las rutas con raíz Windows (`C:\...` o `\\servidor\recurso\...`) se
 *   devuelven con `\`.
 * - Las rutas POSIX se devuelven con `/`.
 * - Las rutas relativas se devuelven con `/`.
 */

interface ParsedPath {
  kind: "windows-drive" | "windows-unc" | "posix" | "relative";
  /** Raíz normalizada con `/` (p. ej. `C:/`, `/`, `//servidor/recurso/`). */
  root: string;
  segments: string[];
}

const WINDOWS_DRIVE_RE = /^([A-Za-z]):(?:[\\/](.*))?$/;
const WINDOWS_DRIVE_ABSOLUTE_RE = /^[A-Za-z]:[\\/]/;
// Esquema URI: letra inicial + letras/dígitos/+.- y dos puntos (https:, data:, asset:...).
const URI_SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*:/;

function normalizeForParsing(value: string): string {
  return value.replace(/\\/g, "/");
}

function parsePath(value: string): ParsedPath {
  const normalized = normalizeForParsing(value);

  // UNC: //servidor/recurso/...
  if (normalized.startsWith("//")) {
    const rest = normalized.split("/").filter((segment) => segment.length > 0);
    const server = rest[0] ?? "";
    const share = rest[1] ?? "";
    const root = share.length > 0 ? `//${server}/${share}/` : `//${server}/`;
    return { kind: "windows-unc", root, segments: rest.slice(2) };
  }

  // Unidad de Windows: C:\... o C:/... (también C: a secas).
  const driveMatch = WINDOWS_DRIVE_RE.exec(normalized);
  if (driveMatch) {
    const letter = driveMatch[1] ?? "";
    const rest = driveMatch[2] ?? "";
    return {
      kind: "windows-drive",
      root: `${letter}:/`,
      segments: rest.split("/").filter((segment) => segment.length > 0),
    };
  }

  // POSIX absoluta.
  if (normalized.startsWith("/")) {
    return {
      kind: "posix",
      root: "/",
      segments: normalized.split("/").filter((segment) => segment.length > 0),
    };
  }

  return {
    kind: "relative",
    root: "",
    segments: normalized.split("/").filter((segment) => segment.length > 0),
  };
}

function resolveSegments(base: ParsedPath, input: string[]): string[] {
  const output: string[] = [];

  for (const segment of input) {
    if (segment === "" || segment === ".") {
      continue;
    }
    if (segment === "..") {
      const last = output[output.length - 1];
      if (last !== undefined && last !== "..") {
        output.pop();
      } else if (base.kind === "relative") {
        // Fuera de una ruta relativa, conservamos los ".." que no se pueden resolver.
        output.push("..");
      }
      // En una raíz absoluta, ".." más allá de la raíz se ignora.
      continue;
    }
    output.push(segment);
  }

  return output;
}

function formatParsedPath(base: ParsedPath, segments: string[]): string {
  switch (base.kind) {
    case "windows-drive": {
      const drive = base.root.slice(0, 2); // "C:"
      return segments.length > 0 ? `${drive}\\${segments.join("\\")}` : `${drive}\\`;
    }
    case "windows-unc": {
      const prefix = base.root.replace(/\/$/, "").replace(/\//g, "\\");
      return segments.length > 0 ? `${prefix}\\${segments.join("\\")}` : `${prefix}\\`;
    }
    case "posix":
      return `/${segments.join("/")}`;
    case "relative":
      return segments.join("/");
  }
}

/** Convierte todas las barras invertidas en `/` (sin tocar el resto). */
export function normalizeSlashes(value: string): string {
  return value.replace(/\\/g, "/");
}

/** `true` si la ruta es absoluta en Windows o POSIX (`C:\`, `\\servidor\recurso`, `/...`). */
export function isAbsolutePath(value: string): boolean {
  return (
    value.startsWith("/") ||
    value.startsWith("\\") ||
    WINDOWS_DRIVE_ABSOLUTE_RE.test(value)
  );
}

/**
 * `true` si el valor es una URL con esquema (http:, https:, data:, asset:, mailto:…).
 * Las rutas de Windows con letra de unidad (`C:\...`) no se consideran URLs.
 */
export function isExternalUrl(value: string): boolean {
  const candidate = value.trim();
  if (candidate.length === 0) {
    return false;
  }
  if (WINDOWS_DRIVE_ABSOLUTE_RE.test(candidate)) {
    return false;
  }
  return URI_SCHEME_RE.test(candidate);
}

/**
 * Directorio de una ruta. Para un nombre de archivo sin carpeta devuelve `""`.
 * Conserva el estilo de la raíz (Windows con `\`, POSIX con `/`).
 */
export function dirname(filePath: string): string {
  const parsed = parsePath(filePath);
  if (parsed.segments.length === 0) {
    return formatParsedPath(parsed, []);
  }
  return formatParsedPath(
    parsed,
    resolveSegments(parsed, parsed.segments.slice(0, -1)),
  );
}

/** Último segmento de la ruta (nombre de archivo o de carpeta). */
export function basename(filePath: string): string {
  const parsed = parsePath(filePath);
  return parsed.segments[parsed.segments.length - 1] ?? "";
}

/**
 * Resuelve `relativePath` respecto al directorio del archivo `fromFile`.
 *
 * - Acepta separadores `/` y `\` mezclados en ambas rutas.
 * - Normaliza `.` y `..` sin salir de la raíz.
 * - Si `relativePath` es absoluta, reemplaza por completo a `fromFile`.
 * - Los espacios se conservan tal cual (no codifica ni decodifica).
 */
export function resolveRelativePath(fromFile: string, relativePath: string): string {
  const base = parsePath(fromFile);
  const directorySegments = base.segments.slice(0, Math.max(0, base.segments.length - 1));
  const relative = parsePath(relativePath);

  if (relative.kind !== "relative") {
    return formatParsedPath(relative, resolveSegments(relative, relative.segments));
  }

  return formatParsedPath(
    base,
    resolveSegments(base, [...directorySegments, ...relative.segments]),
  );
}

function decodeUriSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    // Porcentaje mal formado: se deja el segmento literal.
    return segment;
  }
}

/**
 * Resuelve el destino de una imagen Markdown a una ruta local.
 *
 * Devuelve `null` si el destino está vacío o es una URL externa (`https:`,
 * `data:`, `//cdn...`). Acepta destinos entre `<...>` y decodifica escapes
 * como `%20` para localizar el archivo en disco.
 */
export function resolveAssetPath(markdownFilePath: string, destination: string): string | null {
  const raw = destination.trim();
  const unwrapped =
    raw.startsWith("<") && raw.endsWith(">") ? raw.slice(1, -1).trim() : raw;

  if (unwrapped.length === 0) {
    return null;
  }
  // URL relativa al protocolo (//cdn.ejemplo.com/img.png).
  if (unwrapped.startsWith("//")) {
    return null;
  }
  if (isExternalUrl(unwrapped)) {
    return null;
  }

  // Decodificar por segmentos para que %20 se convierta en espacio sin tocar las barras.
  const decoded = unwrapped
    .split("/")
    .map(decodeUriSegment)
    .join("/");

  return resolveRelativePath(markdownFilePath, decoded);
}

/**
 * Ruta relativa (siempre con `/`) de una imagen dentro de `assets/`, lista para
 * insertarla en Markdown. Si se pasa una ruta completa, usa solo el nombre final.
 */
export function toAssetsRelativePath(fileName: string): string {
  const safeName = normalizeSlashes(fileName).split("/").filter(Boolean).pop() ?? "";
  return safeName.length > 0 ? `assets/${safeName}` : "assets/";
}

/**
 * Une un directorio base con uno o varios segmentos hijos conservando el estilo
 * de separadores de la base (Windows con `\`, POSIX con `/`).
 */
export function joinPath(directory: string, ...parts: string[]): string {
  const base = parsePath(directory);
  const extraSegments = parts.flatMap((part) =>
    normalizeForParsing(part)
      .split("/")
      .filter((segment) => segment.length > 0),
  );
  return formatParsedPath(base, resolveSegments(base, [...base.segments, ...extraSegments]));
}

/**
 * Normaliza una ruta para comparaciones de igualdad y deduplicación
 * (insensible a separadores `/` vs `\` y a mayúsculas en rutas Windows).
 */
export function normalizePathKey(filePath: string): string {
  const parsed = parsePath(filePath);
  const resolved = resolveSegments(parsed, parsed.segments);
  const joined = `${parsed.root}${resolved.join("/")}`;
  if (parsed.kind === "windows-drive" || parsed.kind === "windows-unc") {
    return joined.toLowerCase();
  }
  return joined;
}

/**
 * Devuelve la ruta de `filePath` relativa a `folderPath` con separadores `/`
 * cuando `filePath` está dentro de `folderPath`; en caso contrario devuelve `null`.
 */
export function relativeToFolder(folderPath: string, filePath: string): string | null {
  const folder = parsePath(folderPath);
  const file = parsePath(filePath);
  if (folder.kind !== file.kind) {
    return null;
  }

  const caseInsensitive = folder.kind === "windows-drive" || folder.kind === "windows-unc";
  const folderRoot = caseInsensitive ? folder.root.toLowerCase() : folder.root;
  const fileRoot = caseInsensitive ? file.root.toLowerCase() : file.root;
  if (folderRoot !== fileRoot) {
    return null;
  }

  const folderSegs = resolveSegments(folder, folder.segments);
  const fileSegs = resolveSegments(file, file.segments);
  if (fileSegs.length <= folderSegs.length) {
    return null;
  }

  for (let i = 0; i < folderSegs.length; i++) {
    const a = folderSegs[i] ?? "";
    const b = fileSegs[i] ?? "";
    if (caseInsensitive ? a.toLowerCase() !== b.toLowerCase() : a !== b) {
      return null;
    }
  }

  return fileSegs.slice(folderSegs.length).join("/");
}
