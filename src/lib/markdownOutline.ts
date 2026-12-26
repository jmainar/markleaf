/**
 * Extractor de esquema (outline) de encabezados Markdown ATX (H1–H6).
 *
 * Ignora bloques de código delimitados por cercas (``` o ~~~) siguiendo las
 * reglas de CommonMark y devuelve rangos exactos `(from, to)` dentro del texto
 * recibido, más utilidades para localizar la sección activa según el cursor.
 */

import type { OutlineItem } from "../types/editor";

const OPENING_FENCE_RE = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/;
const ATX_HEADING_RE = /^[ ]{0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const CLOSING_HASHES_RE = /[ \t]+#+[ \t]*$/;

interface FenceState {
  marker: "`" | "~";
  length: number;
}

function isClosingFence(line: string, fence: FenceState): boolean {
  const match = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  if (!match) {
    return false;
  }
  const sequence = match[1] ?? "";
  return sequence[0] === fence.marker && sequence.length >= fence.length;
}

function tryOpenFence(line: string): FenceState | null {
  const match = OPENING_FENCE_RE.exec(line);
  if (!match) {
    return null;
  }
  const sequence = match[1] ?? "";
  const info = match[2] ?? "";
  const marker = sequence[0] === "~" ? "~" : "`";
  // En CommonMark, una cerca con backticks no puede llevar backticks en la info.
  if (marker === "`" && info.includes("`")) {
    return null;
  }
  return { marker, length: sequence.length };
}

function cleanHeadingText(raw: string): string {
  const withoutTrailingSpaces = raw.trimEnd();
  // Si la línea entera tras el espacio inicial son solo `#`, el título está vacío.
  if (/^#+$/.test(withoutTrailingSpaces.trim())) {
    return "";
  }
  const withoutClosing = withoutTrailingSpaces.replace(CLOSING_HASHES_RE, "");
  return withoutClosing.trim();
}

/**
 * Extrae todos los encabezados ATX (H1–H6) del texto Markdown, ignorando los
 * encabezados que aparezcan dentro de bloques de código fenced (``` / ~~~).
 *
 * `from` y `to` son índices de carácter exactos respecto a `markdown` (excluyendo
 * el salto de línea final de cada encabezado).
 */
export function extractOutline(markdown: string): OutlineItem[] {
  if (markdown.length === 0) {
    return [];
  }

  const items: OutlineItem[] = [];
  let fence: FenceState | null = null;
  let offset = 0;
  let lineIndex = 0;

  while (offset <= markdown.length) {
    let lineEnd = offset;
    while (
      lineEnd < markdown.length &&
      markdown[lineEnd] !== "\n" &&
      markdown[lineEnd] !== "\r"
    ) {
      lineEnd++;
    }

    const rawLine = markdown.slice(offset, lineEnd);
    const line = lineIndex === 0 && rawLine.startsWith("\uFEFF") ? rawLine.slice(1) : rawLine;

    if (fence) {
      if (isClosingFence(line, fence)) {
        fence = null;
      }
    } else {
      const opened = tryOpenFence(line);
      if (opened) {
        fence = opened;
      } else {
        const match = ATX_HEADING_RE.exec(line);
        if (match) {
          const hashes = match[1] ?? "#";
          const rest = match[2] ?? "";
          const text = cleanHeadingText(rest);
          if (text.length > 0) {
            items.push({
              level: hashes.length as OutlineItem["level"],
              text,
              from: offset,
              to: lineEnd,
            });
          }
        }
      }
    }

    if (lineEnd >= markdown.length) {
      break;
    }

    // Avanzar sobre `\r\n`, `\n` o `\r`.
    if (markdown[lineEnd] === "\r" && markdown[lineEnd + 1] === "\n") {
      offset = lineEnd + 2;
    } else {
      offset = lineEnd + 1;
    }
    lineIndex++;
  }

  return items;
}

/**
 * Devuelve el índice del encabezado activo para `cursorPos` (el último cuya
 * posición inicial `from <= cursorPos`), o `-1` si no hay ninguno activo.
 */
export function findActiveOutlineIndex(
  items: readonly OutlineItem[],
  cursorPos: number,
): number {
  if (items.length === 0) {
    return -1;
  }

  let active = -1;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item) {
      continue;
    }
    if (item.from <= cursorPos) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

/** Devuelve el encabezado activo para `cursorPos`, o `null` si no aplica. */
export function findActiveOutlineItem(
  items: readonly OutlineItem[],
  cursorPos: number,
): OutlineItem | null {
  const index = findActiveOutlineIndex(items, cursorPos);
  return index >= 0 ? (items[index] ?? null) : null;
}
