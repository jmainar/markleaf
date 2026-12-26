/**
 * Tema de CodeMirror sincronizado con las variables CSS de `global.css`.
 *
 * Todos los colores se leen de variables CSS (`--color-*`), de modo que el
 * tema claro/oscuro cambia solo con `prefers-color-scheme`, sin JavaScript.
 * Las variables `--editor-font-size` y `--editor-line-width` las fijarán los
 * ajustes de la Fase 5.
 */

import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

/** Estilos del editor y de las clases del Live Preview (`cm-lp-*`). */
export const markleafTheme = EditorView.theme({
  "&": {
    height: "100%",
    backgroundColor: "var(--color-bg)",
    color: "var(--color-text)",
    fontSize: "var(--editor-font-size, 1rem)",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-scroller": {
    fontFamily: "var(--font-sans)",
    lineHeight: "1.7",
    overflow: "auto",
  },
  ".cm-content": {
    caretColor: "var(--color-accent)",
    padding: "2rem 1.5rem 4rem",
    margin: "0 auto",
    maxWidth: "var(--editor-line-width, 46rem)",
  },
  ".cm-line": {
    padding: "0",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--color-accent)",
    borderLeftWidth: "2px",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--color-accent-soft)",
  },
  ".cm-selectionMatch": {
    backgroundColor: "var(--color-accent-soft)",
    outline: "1px solid var(--color-border)",
  },
  ".cm-placeholder": {
    color: "var(--color-text-muted)",
  },

  // Marcas en línea
  ".cm-lp-strong": {
    fontWeight: "700",
  },
  ".cm-lp-em": {
    fontStyle: "italic",
  },
  ".cm-lp-strike": {
    textDecoration: "line-through",
    color: "var(--color-text-muted)",
  },
  ".cm-lp-code": {
    fontFamily: "var(--font-mono)",
    fontSize: "0.9em",
    backgroundColor: "var(--color-surface)",
    border: "1px solid var(--color-border)",
    borderRadius: "0.25rem",
    padding: "0.05em 0.3em",
  },
  ".cm-lp-link": {
    color: "var(--color-accent)",
    textDecoration: "underline",
    textUnderlineOffset: "2px",
  },

  // Bloques
  ".cm-lp-h1": { fontSize: "1.9em", fontWeight: "700", lineHeight: "1.25", marginTop: "0.6em" },
  ".cm-lp-h2": { fontSize: "1.55em", fontWeight: "700", lineHeight: "1.3", marginTop: "0.5em" },
  ".cm-lp-h3": { fontSize: "1.3em", fontWeight: "600", lineHeight: "1.35" },
  ".cm-lp-h4": { fontSize: "1.12em", fontWeight: "600" },
  ".cm-lp-h5": { fontSize: "1em", fontWeight: "600", textTransform: "uppercase", letterSpacing: "0.04em" },
  ".cm-lp-h6": { fontSize: "0.9em", fontWeight: "600", color: "var(--color-text-muted)" },
  ".cm-lp-quote": {
    color: "var(--color-text-muted)",
    borderLeft: "3px solid var(--color-accent)",
    paddingLeft: "0.75rem",
  },
  ".cm-lp-hr-line": {
    padding: "0.6rem 0",
  },
  ".cm-lp-hr-source, .cm-lp-hr": {
    color: "var(--color-text-muted)",
  },
  ".cm-lp-hr": {
    border: "0",
    borderTop: "1px solid var(--color-border)",
    margin: "0",
    width: "100%",
  },
  ".cm-lp-bullet": {
    display: "inline-block",
    width: "1.25em",
    textAlign: "center",
    color: "var(--color-accent)",
  },
  ".cm-lp-checkbox": {
    margin: "0 0.35em 0 0",
    verticalAlign: "middle",
    accentColor: "var(--color-accent)",
    cursor: "pointer",
  },
  ".cm-lp-task-done": {
    color: "var(--color-text-muted)",
  },
  ".cm-lp-codeblock": {
    backgroundColor: "var(--color-surface)",
    fontFamily: "var(--font-mono)",
    fontSize: "0.9em",
  },
  ".cm-lp-codeblock-first": {
    borderTopLeftRadius: "0.5rem",
    borderTopRightRadius: "0.5rem",
    paddingTop: "0.5rem",
  },
  ".cm-lp-codeblock-last": {
    borderBottomLeftRadius: "0.5rem",
    borderBottomRightRadius: "0.5rem",
    paddingBottom: "0.5rem",
  },
  ".cm-lp-code-lang": {
    display: "inline-block",
    fontFamily: "var(--font-sans)",
    fontSize: "0.7rem",
    textTransform: "uppercase",
    letterSpacing: "0.08em",
    color: "var(--color-text-muted)",
  },

  // Tablas GFM
  ".cm-lp-table-wrap": {
    margin: "0.75em 0",
    maxWidth: "100%",
    overflowX: "auto",
  },
  ".cm-lp-table": {
    borderCollapse: "collapse",
    fontSize: "0.95em",
    fontFamily: "var(--font-sans)",
  },
  ".cm-lp-table th, .cm-lp-table td": {
    border: "1px solid var(--color-border)",
    padding: "0.3em 0.8em",
    verticalAlign: "top",
    textAlign: "left",
  },
  ".cm-lp-table th": {
    fontWeight: "600",
    backgroundColor: "var(--color-surface)",
  },
  ".cm-lp-table code": {
    fontFamily: "var(--font-mono)",
    fontSize: "0.9em",
    backgroundColor: "var(--color-surface)",
    borderRadius: "0.2rem",
    padding: "0.05em 0.3em",
  },
  ".cm-lp-table a, .cm-lp-table .cm-lp-link": {
    color: "var(--color-accent)",
    textDecoration: "underline",
    textUnderlineOffset: "2px",
  },

  // Imágenes
  ".cm-lp-image": {
    display: "inline-block",
    maxWidth: "100%",
    maxHeight: "18rem",
    margin: "0.25em 0",
    borderRadius: "0.5rem",
    verticalAlign: "middle",
  },
  ".cm-lp-image-placeholder": {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.4em",
    padding: "0.1em 0.55em",
    border: "1px dashed var(--color-border)",
    borderRadius: "0.5rem",
    color: "var(--color-text-muted)",
    fontSize: "0.85em",
    verticalAlign: "middle",
  },
  ".cm-lp-image-badge": {
    fontSize: "0.65rem",
    letterSpacing: "0.08em",
    fontWeight: "600",
    color: "var(--color-accent)",
  },
  ".cm-lp-image-path": {
    fontFamily: "var(--font-mono)",
    fontSize: "0.75rem",
    opacity: "0.8",
  },

  // Notas al pie
  ".cm-lp-footnote-ref": {
    color: "var(--color-accent)",
    fontSize: "0.72em",
    fontWeight: "600",
    cursor: "default",
  },
  ".cm-lp-footnote-def": {
    color: "var(--color-text-muted)",
    fontSize: "0.92em",
  },
  ".cm-lp-footnote-def-label": {
    color: "var(--color-accent)",
    fontSize: "0.75em",
    marginRight: "0.35em",
  },
});

/** Resaltado de sintaxis (Markdown y bloques de código) con variables CSS. */
export const markleafHighlightStyle = HighlightStyle.define([
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.monospace, fontFamily: "var(--font-mono)" },
  { tag: [tags.link, tags.url], color: "var(--color-accent)" },
  { tag: tags.quote, color: "var(--color-text-muted)" },
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: "var(--color-syntax-keyword)" },
  { tag: [tags.string, tags.special(tags.string)], color: "var(--color-syntax-string)" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "var(--color-syntax-comment)", fontStyle: "italic" },
  { tag: [tags.number, tags.bool, tags.null], color: "var(--color-syntax-number)" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "var(--color-syntax-function)" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "var(--color-syntax-type)" },
  { tag: [tags.variableName, tags.propertyName, tags.attributeName], color: "var(--color-syntax-variable)" },
  { tag: [tags.operator, tags.punctuation], color: "var(--color-text-muted)" },
  { tag: [tags.tagName, tags.angleBracket], color: "var(--color-syntax-keyword)" },
]);

/** Extensión completa de tema (editor + resaltado). */
export function markleafEditorTheme(): Extension {
  return [markleafTheme, syntaxHighlighting(markleafHighlightStyle)];
}
