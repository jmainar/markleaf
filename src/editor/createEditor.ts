/**
 * Factoría del editor CodeMirror 6 de markleaf.
 *
 * Decisiones clave:
 * - El documento es el texto Markdown original: nunca se re-serializa. Los
 *   saltos de línea se conservan con `lineEndings` (`src/editor/lineEndings.ts`).
 * - `@codemirror/lang-markdown` sobre `markdownLanguage` (GFM: tablas, tachado,
 *   listas de tareas y autolinks) + `Footnotes` + `@codemirror/language-data`
 *   para resaltar bloques de código sin red.
 * - Un `Compartment` alterna al instante entre Live Preview y código fuente
 *   plano con `Mod-/`.
 * - Búsqueda y reemplazo integrados con `@codemirror/search` (`Mod-f` / `Mod-h`)
 *   y etiquetas traducidas vía `EditorState.phrases`.
 * - La ruta del documento (`documentPath`) permite resolver imágenes locales y
 *   guardar las imágenes pegadas en `assets/`.
 */

import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import {
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
} from "@codemirror/search";
import {
  Compartment,
  EditorSelection,
  EditorState,
  Prec,
  type Extension,
  type StateCommand,
  type Transaction,
} from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightSpecialChars,
  keymap,
  placeholder,
  type KeyBinding,
  type ViewUpdate,
} from "@codemirror/view";
import { t } from "../i18n";
import type { EditorMode } from "../types/editor";
import { formattingKeymap } from "./commands";
import { documentPathInit, documentPathOf, setDocumentPathEffect } from "./documentInfo";
import { Footnotes } from "./footnotesExtension";
import { createDocumentText, documentText, lineEndingsFor } from "./lineEndings";
import { imagePasteHandler, livePreview, type LivePreviewOptions } from "./livePreview";
import { markleafEditorTheme } from "./theme";

export interface EditorStateOptions {
  /** Texto Markdown con cualquier convención de saltos de línea. */
  content: string;
  mode?: EditorMode;
  selection?: { anchor: number; head?: number };
  onChange?: (update: ViewUpdate) => void;
  /** Extensiones adicionales (útil en pruebas). */
  extensions?: Extension;
  /** Opciones del Live Preview (p. ej. conversor de rutas de imágenes). */
  livePreview?: LivePreviewOptions;
}

export interface EditorOptions {
  parent: HTMLElement;
  initialContent?: string;
  initialMode?: EditorMode;
  /** Ruta del documento abierto; `null` si todavía no se ha guardado. */
  documentPath?: string | null;
  /** Texto de marcador cuando el documento está vacío. */
  placeholderText?: string;
  onChange?: (update: ViewUpdate) => void;
  onSelectionChange?: (update: ViewUpdate) => void;
  onModeChange?: (mode: EditorMode) => void;
  /** Opciones del Live Preview (p. ej. conversor de rutas de imágenes). */
  livePreview?: LivePreviewOptions;
}

/** API mínima del editor que consume el shell de escritorio. */
export interface MarkleafEditor {
  readonly view: EditorView;
  /** Texto completo con los saltos de línea originales del archivo. */
  getText(): string;
  /** Reemplaza el documento (p. ej. al abrir otro archivo) y reinicia el historial. */
  setText(text: string): void;
  /** Ruta del documento activo, o `null` si no está guardado. */
  getDocumentPath(): string | null;
  /** Fija la ruta del documento (al abrir o guardar como) y recalcula las imágenes. */
  setDocumentPath(path: string | null): void;
  getMode(): EditorMode;
  setMode(mode: EditorMode): void;
  toggleMode(): EditorMode;
  /** Abre el panel de búsqueda del documento (`Mod+F`). */
  openSearch(): void;
  /** Abre el panel de búsqueda enfocando el campo de reemplazo (`Mod+H`). */
  openReplace(): void;
  /** Coloca el cursor en `pos`, desplaza la vista hasta esa línea y enfoca el editor. */
  scrollToPosition(pos: number): void;
  focus(): void;
  destroy(): void;
}

/** Abre el panel de búsqueda/reemplazo y enfoca el campo «Reemplazar». */
export function openReplacePanel(view: EditorView): boolean {
  openSearchPanel(view);
  const replaceInput = view.dom.querySelector<HTMLInputElement>(
    ".cm-search input[name='replace']",
  );
  if (replaceInput) {
    replaceInput.focus();
    replaceInput.select();
  }
  return true;
}

function searchPhrases(): Record<string, string> {
  return {
    Find: t("search.find"),
    Replace: t("search.replace"),
    next: t("search.next"),
    previous: t("search.previous"),
    all: t("search.all"),
    "match case": t("search.matchCase"),
    regexp: t("search.regexp"),
    "by word": t("search.byWord"),
    replace: t("search.replaceAction"),
    "replace all": t("search.replaceAll"),
    close: t("search.close"),
    "current match": t("search.currentMatch"),
    "on line": t("search.onLine"),
    "replaced match on line $": t("search.replacedMatchOnLine"),
    "replaced $ matches": t("search.replacedMatches"),
    "Go to line": t("search.goToLine"),
    go: t("search.go"),
  };
}

const replaceKeymap: readonly KeyBinding[] = [
  { key: "Mod-h", run: openReplacePanel, scope: "editor search-panel", preventDefault: true },
];

interface StateHooks {
  onChange?: (update: ViewUpdate) => void;
  onSelectionChange?: (update: ViewUpdate) => void;
  toggleMode?: StateCommand;
}

function buildState(
  content: string,
  mode: EditorMode,
  modeCompartment: Compartment,
  hooks: StateHooks,
  context: {
    selection?: { anchor: number; head?: number };
    documentPath?: string | null;
    placeholderText?: string;
    extensions?: Extension;
    livePreview?: LivePreviewOptions;
  } = {},
): EditorState {
  const modeKeymap: KeyBinding[] = hooks.toggleMode
    ? [{ key: "Mod-/", run: hooks.toggleMode }]
    : [];

  return EditorState.create({
    doc: createDocumentText(content),
    selection: context.selection,
    extensions: [
      lineEndingsFor(content),
      documentPathInit(context.documentPath ?? null),
      EditorState.phrases.of(searchPhrases()),
      history(),
      drawSelection(),
      dropCursor(),
      highlightSpecialChars(),
      EditorView.lineWrapping,
      ...(context.placeholderText ? [placeholder(context.placeholderText)] : []),
      markdown({
        base: markdownLanguage,
        codeLanguages: languages,
        extensions: Footnotes,
      }),
      markleafEditorTheme(),
      search({ top: true }),
      highlightSelectionMatches(),
      keymap.of([...replaceKeymap, ...searchKeymap, ...defaultKeymap, ...historyKeymap]),
      Prec.highest(keymap.of([...modeKeymap, ...formattingKeymap])),
      imagePasteHandler(),
      modeCompartment.of(mode === "live" ? livePreview(context.livePreview) : []),
      ...(hooks.onChange || hooks.onSelectionChange
        ? [
            EditorView.updateListener.of((update) => {
              if (update.docChanged) {
                hooks.onChange?.(update);
              }
              if (update.docChanged || update.selectionSet) {
                hooks.onSelectionChange?.(update);
              }
            }),
          ]
        : []),
      ...(context.extensions ? [context.extensions] : []),
    ],
  });
}

/**
 * Crea un `EditorState` sin vista (útil en pruebas y para integraciones que
 * solo necesitan el estado).
 */
export function createEditorState(options: EditorStateOptions): EditorState {
  return buildState(
    options.content,
    options.mode ?? "live",
    new Compartment(),
    {
      onChange: options.onChange,
      toggleMode: undefined,
    },
    {
      selection: options.selection,
      extensions: options.extensions,
      livePreview: options.livePreview,
    },
  );
}

/** Crea la vista de CodeMirror y devuelve el API del editor de markleaf. */
export function createEditor(options: EditorOptions): MarkleafEditor {
  let mode: EditorMode = options.initialMode ?? "live";
  let documentPath = options.documentPath ?? null;
  const modeCompartment = new Compartment();

  const applyMode = (
    next: EditorMode,
    target: { state: EditorState; dispatch: (transaction: Transaction) => void },
  ): boolean => {
    if (next === mode) {
      return false;
    }
    target.dispatch(
      target.state.update({
        effects: modeCompartment.reconfigure(
          next === "live" ? livePreview(options.livePreview) : [],
        ),
      }),
    );
    mode = next;
    options.onModeChange?.(next);
    return true;
  };

  const toggleMode: StateCommand = (target) =>
    applyMode(mode === "live" ? "source" : "live", target);

  const hooks: StateHooks = {
    onChange: options.onChange,
    onSelectionChange: options.onSelectionChange,
    toggleMode,
  };

  const view = new EditorView({
    parent: options.parent,
    state: buildState(options.initialContent ?? "", mode, modeCompartment, hooks, {
      documentPath,
      placeholderText: options.placeholderText,
      livePreview: options.livePreview,
    }),
  });

  const viewTarget = () => ({
    state: view.state,
    dispatch: (transaction: Transaction) => view.dispatch(transaction),
  });

  return {
    view,
    getText: () => documentText(view.state),
    setText: (text) => {
      view.setState(
        buildState(text, mode, modeCompartment, hooks, {
          documentPath,
          placeholderText: options.placeholderText,
          livePreview: options.livePreview,
        }),
      );
    },
    getDocumentPath: () => documentPathOf(view.state),
    setDocumentPath: (path) => {
      documentPath = path;
      view.dispatch({ effects: setDocumentPathEffect.of(path) });
    },
    getMode: () => mode,
    setMode: (next) => {
      applyMode(next, viewTarget());
    },
    toggleMode: () => {
      toggleMode(viewTarget());
      return mode;
    },
    openSearch: () => {
      openSearchPanel(view);
    },
    openReplace: () => {
      openReplacePanel(view);
    },
    scrollToPosition: (pos) => {
      const clamped = Math.max(0, Math.min(pos, view.state.doc.length));
      view.dispatch({
        selection: EditorSelection.cursor(clamped),
        effects: EditorView.scrollIntoView(clamped, { y: "center" }),
        userEvent: "select",
      });
      view.focus();
    },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
}
