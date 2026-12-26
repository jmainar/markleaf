/**
 * Live Preview de marcas en línea: negrita, cursiva, tachado, código inline y
 * enlaces.
 *
 * Las marcas (`**`, `*`, `~~`, backticks, `[`, `](url)`) se ocultan con
 * `Decoration.replace({})` únicamente cuando ninguna selección toca el nodo.
 * El texto visible conserva su estilo mediante `Decoration.mark`.
 */

import { syntaxTree } from "@codemirror/language";
import { EditorState, type Extension, type Range } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { openUrl } from "@tauri-apps/plugin-opener";
import { isModKey } from "../../lib/shortcuts";
import {
  isInsideRenderedTable,
  isRangeActive,
  withoutOverlaps,
  type HiddenRange,
  type TextRange,
} from "./activeRanges";

/** Rango de texto con una clase CSS aplicada. */
export interface StyledRange {
  from: number;
  to: number;
  className: string;
}

/** Resultado del cálculo de marcas en línea (sin objetos de CodeMirror). */
export interface InlinePreview {
  hidden: HiddenRange[];
  styled: StyledRange[];
}

/** Enlace local resuelto a partir de una posición del documento. */
export interface ResolvedLink {
  from: number;
  to: number;
  url: string;
}

const OPENABLE_SCHEMES = ["http:", "https:", "mailto:", "xmpp:"];
const INLINE_LINK_RE = /^\[([^\]]*)\]\(([\s\S]*)\)$/;
const ANGLE_LINK_RE = /^<([^>\s]+)>$/;

/** Forma mínima de un nodo del árbol de sintaxis que usan estos helpers. */
interface SyntaxNodeLike {
  from: number;
  to: number;
  name: string;
  firstChild: SyntaxNodeLike | null;
  nextSibling: SyntaxNodeLike | null;
  parent: SyntaxNodeLike | null;
}

/** Devuelve una URL segura para abrir con el sistema, o `null` si no procede. */
export function toOpenableUrl(raw: string): string | null {
  const value = raw.trim();
  if (value.length === 0) {
    return null;
  }
  if (/^www\./i.test(value)) {
    return `https://${value}`;
  }
  if (/^[\w.+-]+@[\w-]+(\.[\w.-]+)+$/.test(value)) {
    return `mailto:${value}`;
  }
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(value)?.[1]?.toLowerCase();
  if (!scheme || !OPENABLE_SCHEMES.includes(`${scheme}:`)) {
    return null;
  }
  return value;
}

function addMarkedNode(
  state: EditorState,
  node: SyntaxNodeLike,
  markName: string,
  className: string,
  preview: InlinePreview,
): void {
  const marks: { from: number; to: number }[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === markName) {
      marks.push({ from: child.from, to: child.to });
    }
  }

  const open = marks[0];
  const close = marks[marks.length - 1];

  if (open && close && open !== close) {
    preview.styled.push({ from: open.to, to: close.from, className });
    if (!isRangeActive(state, node.from, node.to)) {
      preview.hidden.push({ from: open.from, to: open.to });
      preview.hidden.push({ from: close.from, to: close.to });
    }
    return;
  }

  // Nodo sin marcadores reconocibles: se estiliza completo, sin ocultar nada.
  preview.styled.push({ from: node.from, to: node.to, className });
}

function addLinkNode(state: EditorState, node: SyntaxNodeLike, preview: InlinePreview): void {
  const text = state.sliceDoc(node.from, node.to);
  const match = INLINE_LINK_RE.exec(text);

  if (!match) {
    // Autolink entre ángulos u otras formas: solo se estiliza.
    preview.styled.push({ from: node.from, to: node.to, className: "cm-lp-link" });
    return;
  }

  const textStart = node.from + 1;
  const textEnd = textStart + (match[1]?.length ?? 0);
  preview.styled.push({ from: textStart, to: textEnd, className: "cm-lp-link" });

  if (!isRangeActive(state, node.from, node.to)) {
    preview.hidden.push({ from: node.from, to: textStart });
    if (textEnd < node.to) {
      preview.hidden.push({ from: textEnd, to: node.to });
    }
  }
}

/** Calcula qué marcas en línea se ocultan y qué texto se estiliza. */
export function computeInlinePreview(
  state: EditorState,
  ranges: readonly TextRange[],
): InlinePreview {
  const preview: InlinePreview = { hidden: [], styled: [] };
  const tree = syntaxTree(state);

  for (const range of ranges) {
    tree.iterate({
      from: range.from,
      to: range.to,
      enter(ref) {
        // Dentro de una tabla renderizada el bloque entero se sustituye por un
        // widget: no se aplican decoraciones en línea para no solaparse.
        if (isInsideRenderedTable(state, ref.node)) {
          return;
        }
        switch (ref.name) {
          case "StrongEmphasis":
            addMarkedNode(state, ref.node, "EmphasisMark", "cm-lp-strong", preview);
            break;
          case "Emphasis":
            addMarkedNode(state, ref.node, "EmphasisMark", "cm-lp-em", preview);
            break;
          case "Strikethrough":
            addMarkedNode(state, ref.node, "StrikethroughMark", "cm-lp-strike", preview);
            break;
          case "InlineCode":
            addMarkedNode(state, ref.node, "CodeMark", "cm-lp-code", preview);
            break;
          case "Link":
            addLinkNode(state, ref.node, preview);
            break;
          case "URL":
            // Los autolinks sueltos (sin `[]()`) se estilizan como enlaces.
            if (ref.node.parent?.name !== "Link") {
              preview.styled.push({
                from: ref.from,
                to: ref.to,
                className: "cm-lp-link",
              });
            }
            break;
          default:
            break;
        }
      },
    });
  }

  return preview;
}

/** Convierte el cálculo de marcas en línea en decoraciones de CodeMirror. */
export function buildInlineMarkDecorations(
  state: EditorState,
  ranges: readonly TextRange[],
): DecorationSet {
  const preview = computeInlinePreview(state, ranges);
  const decorations: Range<Decoration>[] = [];

  for (const item of preview.styled) {
    if (item.to > item.from) {
      decorations.push(Decoration.mark({ class: item.className }).range(item.from, item.to));
    }
  }
  for (const item of withoutOverlaps(preview.hidden)) {
    // Un `replace` nunca debe cruzar un salto de línea (CodeMirror lo exige).
    if (item.to > state.doc.lineAt(item.from).to) {
      continue;
    }
    decorations.push(Decoration.replace({}).range(item.from, item.to));
  }

  return Decoration.set(decorations, true);
}

/** Busca el enlace que contiene la posición `pos` (si lo hay). */
export function findLinkAt(state: EditorState, pos: number): ResolvedLink | null {
  const clamped = Math.max(0, Math.min(pos, state.doc.length));
  let node = syntaxTree(state).resolveInner(clamped, 1);

  while (node) {
    if (node.name === "Link") {
      const text = state.sliceDoc(node.from, node.to);
      const inline = INLINE_LINK_RE.exec(text);
      const angle = inline ? null : ANGLE_LINK_RE.exec(text);
      const raw = inline?.[2] ?? angle?.[1];
      if (raw === undefined) {
        return null;
      }
      const url = toOpenableUrl(raw);
      return url ? { from: node.from, to: node.to, url } : null;
    }
    if (node.name === "URL") {
      const url = toOpenableUrl(state.sliceDoc(node.from, node.to));
      return url ? { from: node.from, to: node.to, url } : null;
    }
    const parent = node.parent;
    if (!parent) {
      break;
    }
    node = parent;
  }

  return null;
}

/** Abre enlaces con `Mod+clic` (Ctrl en Windows/Linux, Cmd en macOS). */
export function linkClickHandler(): Extension {
  return EditorView.domEventHandlers({
    mousedown(event, view) {
      if (!isModKey(event)) {
        return false;
      }
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos == null) {
        return false;
      }

      const link = findLinkAt(view.state, pos) ?? findLinkAt(view.state, pos - 1);
      if (!link) {
        return false;
      }

      event.preventDefault();
      void openUrl(link.url).catch((error: unknown) => {
        console.error("No se pudo abrir el enlace:", error);
      });
      return true;
    },
  });
}

/** Extensión del Live Preview para marcas en línea y enlaces. */
export function inlineMarks(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildInlineMarkDecorations(view.state, view.visibleRanges);
      }

      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.viewportChanged ||
          syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
          this.decorations = buildInlineMarkDecorations(
            update.state,
            update.view.visibleRanges,
          );
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
