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
    phaseBadge: "Fase 1 · Base",
    headline: "Escribe Markdown con la claridad de un documento.",
    description:
      "markleaf es un editor de escritorio para escribir Markdown en modo visual, sin perder nunca el control del archivo original.",
    upcoming:
      "La base ya está lista: Tauri v2, React, TypeScript, Tailwind CSS y las pruebas. El editor, la barra lateral y los ajustes llegarán en las siguientes fases.",
    footer: "Tauri v2 · React · TypeScript · Tailwind CSS",
    language: "Idioma: Español",
  },
  common: {
    loading: "Cargando…",
  },
} as const;
