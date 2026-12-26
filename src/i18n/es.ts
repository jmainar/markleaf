/**
 * Textos de la interfaz en español.
 *
 * Única fuente de verdad para las cadenas visibles de la aplicación. Al añadir
 * un idioma nuevo, se crea un diccionario hermano con la misma forma.
 */
export const es = {
  app: {
    name: "markleaf",
    tagline: "Editor Markdown WYSIWYG",
    title: "markleaf — Editor Markdown WYSIWYG",
  },
  shell: {
    phaseBadge: "Fase 3 · Editor",
    footer: "Tauri v2 · React · TypeScript · Tailwind CSS · CodeMirror 6",
    language: "Idioma: Español",
  },
  editor: {
    modeLive: "Live Preview",
    modeSource: "Código fuente",
    toggleMode: "Alternar entre Live Preview y código fuente",
    hintMode: "Cambia de modo con",
    hintLink: "Abre enlaces con",
    hintFormat: "Formato",
    formatBold: "Negrita",
    formatItalic: "Cursiva",
    formatStrikethrough: "Tachado",
    formatCode: "Código",
    formatLink: "Enlace",
    table: "Tabla Markdown. Haz clic para editar su texto fuente",
    image: {
      alt: "imagen",
      unavailable: "Imagen no disponible",
      noDocument: "Guarda el documento para previsualizar las imágenes locales",
    },
    footnote: "Nota al pie",
    pasteImage: {
      unsaved:
        "Guarda el documento antes de pegar una imagen: así se podrá crear la carpeta assets/ junto al archivo.",
      error: "No se pudo guardar la imagen pegada:",
    },
    taskCheckbox: "Casilla de tarea",
    codeLanguage: "Lenguaje del bloque de código",
    linkPlaceholder: "url",
  },
  common: {
    loading: "Cargando…",
  },
} as const;
