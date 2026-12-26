/**
 * Extensión de parser para notas al pie (`[^id]` y `[^id]: definición`).
 *
 * `@lezer/markdown` no incluye notas al pie, así que se añaden dos nodos:
 * - `FootnoteReference`: referencia en línea `[^id]`.
 * - `FootnoteDefinition`: definición a nivel de bloque `[^id]: texto`.
 *
 * El renderizado visual avanzado llega en la Fase 4 (`footnotes.ts`); aquí solo
 * se expone la estructura en el árbol de sintaxis.
 */

import type {
  BlockContext,
  InlineContext,
  LeafBlock,
  LeafBlockParser,
  Line,
  MarkdownExtension,
} from "@lezer/markdown";

const FOOTNOTE_REFERENCE_RE = /^\[\^([^\]\s]+)\]/;
const FOOTNOTE_DEFINITION_RE = /^\[\^([^\]\s]+)\]:[ \t]*/;

class FootnoteDefinitionParser implements LeafBlockParser {
  /** El marco de bloques decide si la definición continúa (ver `endLeaf`). */
  nextLine(): boolean {
    return false;
  }

  finish(cx: BlockContext, leaf: LeafBlock): boolean {
    const match = FOOTNOTE_DEFINITION_RE.exec(leaf.content);
    if (!match) {
      return false;
    }

    const labelLength = match[0].length;
    const end = leaf.start + leaf.content.length;

    cx.addLeafElement(
      leaf,
      cx.elt("FootnoteDefinition", leaf.start, end, [
        cx.elt("FootnoteLabel", leaf.start, leaf.start + labelLength),
        ...cx.parser.parseInline(leaf.content.slice(labelLength), leaf.start + labelLength),
      ]),
    );
    return true;
  }
}

/** Extensión de Markdown para notas al pie. */
export const Footnotes: MarkdownExtension = {
  defineNodes: [
    { name: "FootnoteDefinition", block: true },
    { name: "FootnoteLabel" },
    { name: "FootnoteReference" },
  ],
  parseBlock: [
    {
      name: "FootnoteDefinition",
      before: "LinkReference",
      leaf(_cx: BlockContext, leaf: LeafBlock) {
        return FOOTNOTE_DEFINITION_RE.test(leaf.content)
          ? new FootnoteDefinitionParser()
          : null;
      },
      endLeaf(_cx: BlockContext, line: Line, leaf: LeafBlock) {
        const content = line.text.slice(line.pos);
        // Una definición nueva siempre empieza un bloque nuevo.
        if (FOOTNOTE_DEFINITION_RE.test(content)) {
          return true;
        }
        // No se interrumpen párrafos normales.
        if (!leaf.parsers.some((parser) => parser instanceof FootnoteDefinitionParser)) {
          return false;
        }
        // Solo las líneas indentadas continúan la definición.
        return line.indent < line.baseIndent + 2;
      },
    },
  ],
  parseInline: [
    {
      name: "FootnoteReference",
      before: "Link",
      parse(cx: InlineContext, next: number, pos: number): number {
        if (next !== 91 /* [ */) {
          return -1;
        }
        const match = FOOTNOTE_REFERENCE_RE.exec(cx.slice(pos, cx.end));
        if (!match) {
          return -1;
        }
        const end = pos + match[0].length;
        return cx.addElement(
          cx.elt("FootnoteReference", pos, end, [cx.elt("FootnoteLabel", pos, end)]),
        );
      },
    },
  ],
};
