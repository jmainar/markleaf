/**
 * Utilidades de búsqueda rápida difusa (Quick Open, `Mod+P`).
 *
 * Combina los archivos Markdown de la carpeta abierta y `recentFiles` evitando
 * duplicados, y puntúa coincidencias sin distinguir mayúsculas ni acentos.
 */

import type { FileNode } from "../types/editor";
import { basename, normalizePathKey, normalizeSlashes, relativeToFolder } from "./paths";

export type QuickOpenSource = "folder" | "recent";

export interface QuickOpenItem {
  /** Ruta absoluta en disco. */
  path: string;
  /** Nombre del archivo (p. ej. `guia.md`). */
  name: string;
  /** Ruta visible (relativa a la carpeta abierta cuando pertenece a ella). */
  displayPath: string;
  /** Origen principal para etiqueta discreta. */
  source: QuickOpenSource;
  /** Índice en `recentFiles` (0 = más reciente), o `-1` si no es reciente. */
  recentIndex: number;
}

const WORD_SEPARATORS = new Set(["/", "\\", "-", "_", ".", " "]);

/** Normaliza texto para comparación: sin diacríticos y en minúsculas. */
export function normalizeForSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Aplana recursivamente un árbol de `FileNode` devolviendo solo archivos. */
export function flattenFileTree(nodes: readonly FileNode[]): FileNode[] {
  const files: FileNode[] = [];
  const walk = (list: readonly FileNode[]) => {
    for (const node of list) {
      if (node.isDirectory) {
        if (node.children) {
          walk(node.children);
        }
      } else {
        files.push(node);
      }
    }
  };
  walk(nodes);
  return files;
}

/**
 * Construye la lista deduplicada de candidatos de Quick Open combinando los
 * archivos de la carpeta abierta y los archivos recientes.
 */
export function buildQuickOpenItems(
  tree: readonly FileNode[],
  recentFiles: readonly string[],
  folderPath: string | null = null,
): QuickOpenItem[] {
  const recentRankByKey = new Map<string, number>();
  recentFiles.forEach((recentPath, index) => {
    const key = normalizePathKey(recentPath);
    if (!recentRankByKey.has(key)) {
      recentRankByKey.set(key, index);
    }
  });

  const byKey = new Map<string, QuickOpenItem>();

  for (const file of flattenFileTree(tree)) {
    const key = normalizePathKey(file.path);
    if (byKey.has(key)) {
      continue;
    }
    const rel = folderPath ? relativeToFolder(folderPath, file.path) : null;
    const recentIndex = recentRankByKey.get(key) ?? -1;
    byKey.set(key, {
      path: file.path,
      name: file.name || basename(file.path),
      displayPath: rel ?? normalizeSlashes(file.path),
      source: "folder",
      recentIndex,
    });
  }

  recentFiles.forEach((recentPath, index) => {
    if (recentPath.trim().length === 0) {
      return;
    }
    const key = normalizePathKey(recentPath);
    if (byKey.has(key)) {
      return;
    }
    const rel = folderPath ? relativeToFolder(folderPath, recentPath) : null;
    byKey.set(key, {
      path: recentPath,
      name: basename(recentPath) || recentPath,
      displayPath: rel ?? normalizeSlashes(recentPath),
      source: "recent",
      recentIndex: index,
    });
  });

  return [...byKey.values()].sort((a, b) => {
    const aRecent = a.recentIndex >= 0;
    const bRecent = b.recentIndex >= 0;
    if (aRecent && bRecent) {
      return a.recentIndex - b.recentIndex;
    }
    if (aRecent !== bRecent) {
      return aRecent ? -1 : 1;
    }
    return a.displayPath.localeCompare(b.displayPath, "es", { sensitivity: "base" });
  });
}

/**
 * Calcula una puntuación difusa para `query` sobre `target`, o `null` si todos
 * los caracteres de `query` no aparecen en orden en `target`.
 *
 * Mayor puntuación significa mejor coincidencia.
 */
export function fuzzyMatchScore(query: string, target: string): number | null {
  const cleanQuery = normalizeForSearch(query.trim());
  if (cleanQuery.length === 0) {
    return 0;
  }

  const cleanTarget = normalizeForSearch(target);
  if (cleanTarget.length === 0 || cleanQuery.length > cleanTarget.length) {
    return null;
  }

  // Coincidencia exacta o de prefijo directo.
  if (cleanTarget === cleanQuery) {
    return 1000 - cleanTarget.length;
  }

  const exactSubstringIndex = cleanTarget.indexOf(cleanQuery);

  // Emparejamiento difuso greedy con preferencia por inicios de palabra.
  let queryIndex = 0;
  let score = 0;
  let consecutive = 0;
  let firstMatchIndex = -1;

  for (let targetIndex = 0; targetIndex < cleanTarget.length && queryIndex < cleanQuery.length; targetIndex++) {
    if (cleanTarget[targetIndex] === cleanQuery[queryIndex]) {
      if (firstMatchIndex === -1) {
        firstMatchIndex = targetIndex;
      }
      score += 10;
      if (consecutive > 0) {
        score += 12 + consecutive * 4;
      }
      if (targetIndex === 0) {
        score += 25;
      } else {
        const prev = cleanTarget[targetIndex - 1] ?? "";
        if (WORD_SEPARATORS.has(prev)) {
          score += 20;
        }
      }
      consecutive++;
      queryIndex++;
    } else {
      consecutive = 0;
    }
  }

  if (queryIndex < cleanQuery.length) {
    return null;
  }

  if (exactSubstringIndex === 0) {
    score += 120;
  } else if (exactSubstringIndex > 0) {
    const prev = cleanTarget[exactSubstringIndex - 1] ?? "";
    score += WORD_SEPARATORS.has(prev) ? 90 : 60;
  }

  // Pequeña penalización por empezar tarde o ser muy largo.
  score -= Math.min(firstMatchIndex, 40) * 0.5;
  score -= cleanTarget.length * 0.15;

  return score;
}

function stripMarkdownExtension(name: string): string {
  return name.replace(/\.(md|markdown)$/i, "");
}

/**
 * Filtra y ordena `items` por relevancia para `query`.
 * Si `query` está vacía, conserva el orden base (recientes primero y luego carpeta).
 */
export function filterQuickOpenItems(
  items: readonly QuickOpenItem[],
  query: string,
): QuickOpenItem[] {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return [...items];
  }

  const scored: { item: QuickOpenItem; score: number }[] = [];

  for (const item of items) {
    const stemScore = fuzzyMatchScore(trimmed, stripMarkdownExtension(item.name));
    const nameScore = fuzzyMatchScore(trimmed, item.name);
    const pathScore = fuzzyMatchScore(trimmed, item.displayPath);

    let bestScore: number | null = null;
    if (stemScore !== null) {
      bestScore = Math.max(bestScore ?? -Infinity, stemScore + 180);
    }
    if (nameScore !== null) {
      bestScore = Math.max(bestScore ?? -Infinity, nameScore + 140);
    }
    if (pathScore !== null) {
      bestScore = Math.max(bestScore ?? -Infinity, pathScore);
    }

    if (bestScore !== null) {
      // Impulso ligero para archivos recientes en caso de coincidencias cercanas.
      const recentBonus = item.recentIndex >= 0 ? Math.max(2, 12 - item.recentIndex) : 0;
      scored.push({ item, score: bestScore + recentBonus });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (a.item.displayPath.length !== b.item.displayPath.length) {
      return a.item.displayPath.length - b.item.displayPath.length;
    }
    return a.item.displayPath.localeCompare(b.item.displayPath, "es", { sensitivity: "base" });
  });

  return scored.map((entry) => entry.item);
}
