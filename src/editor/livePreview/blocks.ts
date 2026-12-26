/**
 * Live Preview de bloques: encabezados, citas, separadores, listas, casillas de
 * tarea y bloques de código.
 *
 * - Encabezados ATX: se oculta `# ` y la línea recibe su escala tipográfica.
 * - Citas: se oculta `> ` y la línea se estiliza como cita.
 * - Separadores (`---`): se sustituyen por un widget `<hr>`.
 * - Listas: el marcador se sustituye por un punto; en las tareas, por una
 *   casilla interactiva que alterna el carácter real del documento.
 * - Bloques de código: se ocultan las vallas y se muestra el lenguaje.
 *
 * Nada se oculta mientras el cursor o la selección estén en la línea o el
 * bloque correspondiente. Las tablas, imágenes y notas al pie se dejan como
 * texto fuente hasta la Fase 4.
 */

import { syntaxTree } from "@codemirror/language";
import type { EditorState, Extension, Line, Range } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { t } from "../../i18n";
import type { CommandTarget } from "../commands";
import {
  isLineActive,
  isRangeActive,
  spacesAfter,
  type HiddenRange,
  type TextRange,
} from "./activeRanges";

export type BlockWidgetKind = "hr" | "bullet" | "checkbox" | "code-language";

/** Sustitución de un rango de sintaxis por un widget. */
export interface BlockWidget {
  from: number;
  to: number;
  kind: BlockWidgetKind;
  checked?: boolean;
  /** Posición del `TaskMarker` (`[ ]`) en el documento. */
  markerPos?: number;
  language?: string;
}

/** Clase CSS aplicada a una línea completa. */
export interface LineClass {
  lineFrom: number;
  className: string;
}

/** Resultado del cálculo de bloques (sin objetos de CodeMirror). */
export interface BlockPreview {
  hidden: HiddenRange[];
  lineClasses: LineClass[];
  widgets: BlockWidget[];
}

const ATX_HEADING_RE = /^ATXHeading([1-6])$/;
const UNORDERED_MARK_RE = /^[*+-]$/;

/**
 * Alterna el carácter real de una casilla (`[ ]` ↔ `[x]`).
 * `markerPos` es la posición del `TaskMarker`; el carácter está en `markerPos + 1`.
 */
export function toggleTaskMarker(target: CommandTarget, markerPos: number): boolean {
  const current = target.state.sliceDoc(markerPos + 1, markerPos + 2);
  if (current !== " " && current !== "x" && current !== "X") {
    return false;
  }
  if (!target.dispatch) {
    return false;
  }

  const next = current === " " ? "x" : " ";
  target.dispatch(
    target.state.update({
      changes: { from: markerPos + 1, to: markerPos + 2, insert: next },
      userEvent: "input",
    }),
  );
  return true;
}

class BulletWidget extends WidgetType {
  override eq(other: BulletWidget): boolean {
    return other instanceof BulletWidget;
  }

  override toDOM(): HTMLElement {
    const bullet = document.createElement("span");
    bullet.className = "cm-lp-bullet";
    bullet.textContent = "•";
    bullet.setAttribute("aria-hidden", "true");
    return bullet;
  }
}

class HorizontalRuleWidget extends WidgetType {
  override eq(other: HorizontalRuleWidget): boolean {
    return other instanceof HorizontalRuleWidget;
  }

  override toDOM(): HTMLElement {
    const rule = document.createElement("hr");
    rule.className = "cm-lp-hr";
    return rule;
  }
}

class CodeLanguageWidget extends WidgetType {
  constructor(private readonly language: string) {
    super();
  }

  override eq(other: CodeLanguageWidget): boolean {
    return other instanceof CodeLanguageWidget && other.language === this.language;
  }

  override toDOM(): HTMLElement {
    const label = document.createElement("span");
    label.className = "cm-lp-code-lang";
    label.textContent = this.language;
    label.setAttribute("aria-label", `${t("editor.codeLanguage")}: ${this.language}`);
    return label;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(
    private readonly checked: boolean,
    private readonly markerPos: number,
  ) {
    super();
  }

  override eq(other: CheckboxWidget): boolean {
    return (
      other instanceof CheckboxWidget &&
      other.checked === this.checked &&
      other.markerPos === this.markerPos
    );
  }

  override toDOM(view: EditorView): HTMLElement {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "cm-lp-checkbox";
    box.checked = this.checked;
    box.setAttribute("aria-label", t("editor.taskCheckbox"));
    box.addEventListener("click", () => {
      toggleTaskMarker(view, this.markerPos);
    });
    return box;
  }

  /** La casilla gestiona sus propios eventos; el editor no debe interpretarlos. */
  override ignoreEvent(): boolean {
    return true;
  }
}

function createWidget(widget: BlockWidget): WidgetType {
  switch (widget.kind) {
    case "hr":
      return new HorizontalRuleWidget();
    case "bullet":
      return new BulletWidget();
    case "checkbox":
      return new CheckboxWidget(widget.checked === true, widget.markerPos ?? widget.from);
    case "code-language":
      return new CodeLanguageWidget(widget.language ?? "");
  }
}

/** Calcula qué sintaxis de bloque se oculta, qué widgets se insertan y qué clases se aplican. */
export function computeBlockPreview(
  state: EditorState,
  ranges: readonly TextRange[],
): BlockPreview {
  const preview: BlockPreview = { hidden: [], lineClasses: [], widgets: [] };
  const classes = new Map<number, Set<string>>();
  const visited = new Set<string>();

  const addLineClass = (line: Line, className: string) => {
    let lineClasses = classes.get(line.from);
    if (!lineClasses) {
      lineClasses = new Set<string>();
      classes.set(line.from, lineClasses);
    }
    lineClasses.add(className);
  };

  const tree = syntaxTree(state);

  for (const range of ranges) {
    tree.iterate({
      from: range.from,
      to: range.to,
      enter(node) {
        // Un nodo puede solapar varios rangos visibles: se procesa una sola vez.
        const key = `${node.name}:${node.from}:${node.to}`;
        if (visited.has(key)) {
          return;
        }
        visited.add(key);

        const heading = ATX_HEADING_RE.exec(node.name);
        if (heading) {
          const line = state.doc.lineAt(node.from);
          addLineClass(line, `cm-lp-h${heading[1]}`);

          if (!isLineActive(state, line)) {
            const text = state.sliceDoc(node.from, line.to);
            const open = /^#{1,6}[ \t]+/.exec(text);
            if (open) {
              preview.hidden.push({ from: node.from, to: node.from + open[0].length });
              const close = /[ \t]+#+[ \t]*$/.exec(text);
              if (close && close.index >= open[0].length) {
                preview.hidden.push({
                  from: node.from + close.index,
                  to: node.from + close.index + close[0].length,
                });
              }
            }
          }
          return;
        }

        switch (node.name) {
          case "SetextHeading1":
          case "SetextHeading2": {
            const line = state.doc.lineAt(node.from);
            addLineClass(line, node.name === "SetextHeading1" ? "cm-lp-h1" : "cm-lp-h2");
            break;
          }

          case "QuoteMark": {
            const line = state.doc.lineAt(node.from);
            addLineClass(line, "cm-lp-quote");
            if (!isLineActive(state, line)) {
              const to = Math.min(line.to, node.to + spacesAfter(state, node.to, line.to));
              preview.hidden.push({ from: node.from, to });
            }
            break;
          }

          case "HorizontalRule": {
            const line = state.doc.lineAt(node.from);
            if (isLineActive(state, line)) {
              addLineClass(line, "cm-lp-hr-source");
            } else {
              addLineClass(line, "cm-lp-hr-line");
              if (line.to > line.from) {
                preview.widgets.push({ from: line.from, to: line.to, kind: "hr" });
              }
            }
            break;
          }

          case "ListItem": {
            const mark = node.node.firstChild;
            if (!mark || mark.name !== "ListMark") {
              break;
            }
            const line = state.doc.lineAt(mark.from);
            const sibling = mark.nextSibling;
            const taskMarker =
              sibling && sibling.name === "Task" && sibling.firstChild?.name === "TaskMarker"
                ? sibling.firstChild
                : null;

            if (taskMarker) {
              const checked = /[xX]/.test(state.sliceDoc(taskMarker.from, taskMarker.to));
              addLineClass(line, "cm-lp-task");
              if (checked) {
                addLineClass(line, "cm-lp-task-done");
              }
            }

            if (isLineActive(state, line)) {
              break;
            }

            const markerEnd = taskMarker ? taskMarker.to : mark.to;
            const to = Math.min(line.to, markerEnd + spacesAfter(state, markerEnd, line.to));
            if (to <= mark.from) {
              break;
            }

            if (taskMarker) {
              preview.widgets.push({
                from: mark.from,
                to,
                kind: "checkbox",
                checked: /[xX]/.test(state.sliceDoc(taskMarker.from, taskMarker.to)),
                markerPos: taskMarker.from,
              });
            } else if (UNORDERED_MARK_RE.test(state.sliceDoc(mark.from, mark.to))) {
              preview.widgets.push({ from: mark.from, to, kind: "bullet" });
            }
            // En listas ordenadas (`1.`) el número se deja visible.
            break;
          }

          case "FencedCode": {
            const openMark = node.node.firstChild;
            if (!openMark || openMark.name !== "CodeMark") {
              break;
            }
            const info =
              openMark.nextSibling?.name === "CodeInfo" ? openMark.nextSibling : null;
            const last = node.node.lastChild;
            const closeMark =
              last && last !== openMark && last.name === "CodeMark" ? last : null;

            const firstLine = state.doc.lineAt(node.from).number;
            const lastLine = state.doc.lineAt(node.to).number;
            for (let number = firstLine; number <= lastLine; number++) {
              const line = state.doc.line(number);
              addLineClass(line, "cm-lp-codeblock");
              if (number === firstLine) {
                addLineClass(line, "cm-lp-codeblock-first");
              }
              if (number === lastLine) {
                addLineClass(line, "cm-lp-codeblock-last");
              }
            }

            if (!isRangeActive(state, node.from, node.to)) {
              if (info) {
                preview.widgets.push({
                  from: openMark.from,
                  to: info.to,
                  kind: "code-language",
                  language: state.sliceDoc(info.from, info.to).trim(),
                });
              } else {
                preview.hidden.push({ from: openMark.from, to: openMark.to });
              }
              if (closeMark && closeMark.to > closeMark.from) {
                preview.hidden.push({ from: closeMark.from, to: closeMark.to });
              }
            }
            break;
          }

          case "CodeBlock": {
            const firstLine = state.doc.lineAt(node.from).number;
            const lastLine = state.doc.lineAt(node.to).number;
            for (let number = firstLine; number <= lastLine; number++) {
              const line = state.doc.line(number);
              addLineClass(line, "cm-lp-codeblock");
              if (number === firstLine) {
                addLineClass(line, "cm-lp-codeblock-first");
              }
              if (number === lastLine) {
                addLineClass(line, "cm-lp-codeblock-last");
              }
            }
            break;
          }

          default:
            break;
        }
      },
    });
  }

  for (const [lineFrom, lineClasses] of classes) {
    for (const className of lineClasses) {
      preview.lineClasses.push({ lineFrom, className });
    }
  }

  return preview;
}

/** Convierte el cálculo de bloques en decoraciones de CodeMirror. */
export function buildBlockDecorations(
  state: EditorState,
  ranges: readonly TextRange[],
): DecorationSet {
  const preview = computeBlockPreview(state, ranges);
  const decorations: Range<Decoration>[] = [];

  for (const item of preview.lineClasses) {
    decorations.push(Decoration.line({ class: item.className }).range(item.lineFrom));
  }

  // Los `replace` no pueden solaparse: se ordenan y se descartan los conflictivos.
  const replacements = [
    ...preview.hidden.map((range) => ({ ...range, widget: undefined as BlockWidget | undefined })),
    ...preview.widgets.map((widget) => ({
      from: widget.from,
      to: widget.to,
      widget,
    })),
  ]
    .filter((item) => item.to > item.from)
    .sort((a, b) => a.from - b.from || a.to - b.to);

  let lastTo = -1;
  for (const item of replacements) {
    if (item.from < lastTo) {
      continue;
    }
    // Un `replace` nunca debe cruzar un salto de línea (CodeMirror lo exige).
    if (item.to > state.doc.lineAt(item.from).to) {
      continue;
    }
    lastTo = item.to;
    decorations.push(
      item.widget
        ? Decoration.replace({ widget: createWidget(item.widget) }).range(item.from, item.to)
        : Decoration.replace({}).range(item.from, item.to),
    );
  }

  return Decoration.set(decorations, true);
}

/** Extensión del Live Preview para bloques. */
export function blockPreview(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildBlockDecorations(view.state, view.visibleRanges);
      }

      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.viewportChanged ||
          syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
          this.decorations = buildBlockDecorations(update.state, update.view.visibleRanges);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
