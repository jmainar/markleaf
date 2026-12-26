/**
 * Notas al pie con aspecto limpio.
 *
 * - `[^id]` (referencia) se muestra como un superíndice discreto.
 * - `[^id]: texto` (definición) oculta la etiqueta y deja el contenido como
 *   una línea de nota.
 *
 * El Markdown original no cambia: al situar el cursor en la línea se vuelve a
 * mostrar el texto fuente completo. El parser de estos nodos vive en
 * `src/editor/footnotesExtension.ts`.
 */

import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Extension, type Range } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { t } from "../../i18n";
import {
  isInsideRenderedTable,
  isLineActive,
  isRangeActive,
  type TextRange,
} from "./activeRanges";
import type { LineClass } from "./blocks";

export type FootnoteWidgetKind = "reference" | "definition-label";

/** Sustitución visual de una referencia o de la etiqueta de una definición. */
export interface FootnoteWidget {
  from: number;
  to: number;
  kind: FootnoteWidgetKind;
  id: string;
}

export interface FootnotePreview {
  widgets: FootnoteWidget[];
  lineClasses: LineClass[];
}

const FOOTNOTE_ID_RE = /^\[\^([^\]\s]+)\]/;
const DEFINITION_LABEL_RE = /^\[\^[^\]\s]+\]:/;

/** Calcula las sustituciones y clases de línea de las notas al pie. */
export function computeFootnotePreview(
  state: EditorState,
  ranges: readonly TextRange[],
): FootnotePreview {
  const preview: FootnotePreview = { widgets: [], lineClasses: [] };
  const visited = new Set<string>();
  const tree = syntaxTree(state);

  for (const range of ranges) {
    tree.iterate({
      from: range.from,
      to: range.to,
      enter(node) {
        const key = `${node.name}:${node.from}:${node.to}`;
        if (visited.has(key) || isInsideRenderedTable(state, node.node)) {
          return;
        }
        visited.add(key);

        if (node.name === "FootnoteReference") {
          const match = FOOTNOTE_ID_RE.exec(state.sliceDoc(node.from, node.to));
          if (!match) {
            return;
          }
          if (!isRangeActive(state, node.from, node.to)) {
            preview.widgets.push({
              from: node.from,
              to: node.to,
              kind: "reference",
              id: match[1] ?? "",
            });
          }
          return;
        }

        if (node.name === "FootnoteDefinition") {
          const line = state.doc.lineAt(node.from);
          preview.lineClasses.push({ lineFrom: line.from, className: "cm-lp-footnote-def" });

          const label = node.node.firstChild;
          if (!label || label.name !== "FootnoteLabel" || isLineActive(state, line)) {
            return;
          }

          const text = state.sliceDoc(label.from, label.to);
          const labelLength = DEFINITION_LABEL_RE.exec(text)?.[0].length;
          const id = FOOTNOTE_ID_RE.exec(text)?.[1];
          if (!labelLength || !id) {
            return;
          }

          preview.widgets.push({
            from: label.from,
            to: label.from + labelLength,
            kind: "definition-label",
            id,
          });
        }
      },
    });
  }

  return preview;
}

class FootnoteWidgetType extends WidgetType {
  constructor(
    private readonly kind: FootnoteWidgetKind,
    private readonly id: string,
  ) {
    super();
  }

  override eq(other: FootnoteWidgetType): boolean {
    return other instanceof FootnoteWidgetType && other.kind === this.kind && other.id === this.id;
  }

  override toDOM(): HTMLElement {
    const marker = document.createElement("sup");
    marker.className =
      this.kind === "reference" ? "cm-lp-footnote-ref" : "cm-lp-footnote-def-label";
    marker.textContent = this.id;
    marker.title = `${t("editor.footnote")}: ${this.id}`;
    return marker;
  }

  /** Un clic coloca el cursor y revela el texto fuente. */
  override ignoreEvent(): boolean {
    return false;
  }
}

/** Convierte el cálculo de notas al pie en decoraciones. */
export function buildFootnoteDecorations(
  state: EditorState,
  ranges: readonly TextRange[],
): DecorationSet {
  const preview = computeFootnotePreview(state, ranges);
  const decorations: Range<Decoration>[] = [];

  for (const item of preview.lineClasses) {
    decorations.push(Decoration.line({ class: item.className }).range(item.lineFrom));
  }
  for (const widget of preview.widgets) {
    if (widget.to > widget.from && state.doc.lineAt(widget.from).to >= widget.to) {
      decorations.push(
        Decoration.replace({ widget: new FootnoteWidgetType(widget.kind, widget.id) }).range(
          widget.from,
          widget.to,
        ),
      );
    }
  }

  return Decoration.set(decorations, true);
}

/** Extensión del Live Preview para notas al pie. */
export function footnotes(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildFootnoteDecorations(view.state, view.visibleRanges);
      }

      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.viewportChanged ||
          syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
          this.decorations = buildFootnoteDecorations(update.state, update.view.visibleRanges);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
