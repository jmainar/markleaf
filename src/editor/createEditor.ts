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
 * - La ruta del documento (`documentPath`) permite resolver imágenes locales y
 *   guardar las imágenes pegadas en `assets/`.
 */

import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { highlightSelectionMatches } from "@codemirror/search";
import {
  Compartment,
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
  type KeyBinding,
  type ViewUpdate,
} from "@codemirror/view";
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
  onChange?: (update: ViewUpdate) => void;
  onModeChange?: (mode: EditorMode) => void;
  /** Opciones del Live Preview (p. ej. conversor de rutas de imágenes). */
  livePreview?: LivePreviewOptions;
}

/** API mínima del editor que consume el `EditorHost`. */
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
  focus(): void;
  destroy(): void;
}

interface StateHooks {
  onChange?: (update: ViewUpdate) => void;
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
      history(),
      drawSelection(),
      dropCursor(),
      highlightSpecialChars(),
      EditorView.lineWrapping,
      markdown({
        base: markdownLanguage,
        codeLanguages: languages,
        extensions: Footnotes,
      }),
      markleafEditorTheme(),
      highlightSelectionMatches(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      Prec.highest(keymap.of([...modeKeymap, ...formattingKeymap])),
      imagePasteHandler(),
      modeCompartment.of(mode === "live" ? livePreview(context.livePreview) : []),
      ...(hooks.onChange
        ? [
            EditorView.updateListener.of((update) => {
              if (update.docChanged) {
                hooks.onChange?.(update);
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
  return buildState(options.content, options.mode ?? "live", new Compartment(), {
    onChange: options.onChange,
    toggleMode: undefined,
  }, {
    selection: options.selection,
    extensions: options.extensions,
    livePreview: options.livePreview,
  });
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

  const hooks: StateHooks = { onChange: options.onChange, toggleMode };

  const view = new EditorView({
    parent: options.parent,
    state: buildState(options.initialContent ?? "", mode, modeCompartment, hooks, {
      documentPath,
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
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
}
