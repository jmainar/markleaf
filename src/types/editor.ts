/**
 * Tipos compartidos del editor y de la configuración de markleaf.
 *
 * Estos contratos se alinean con los comandos Rust y los ajustes persistidos
 * que se implementarán en la Fase 2.
 */

/** Preferencia de tema: sincronizada con el SO o forzada por el usuario. */
export type ThemePreference = "system" | "light" | "dark";

/** Modo de edición del documento. */
export type EditorMode = "live" | "source";

/** Familia tipográfica del editor. */
export type FontFamilyPreference = "sans" | "serif" | "mono";

/** Ajustes persistidos en el directorio de configuración de la app. */
export interface Settings {
  theme: ThemePreference;
  fontFamily: FontFamilyPreference;
  /** Tamaño de fuente en píxeles. */
  fontSize: number;
  /** Ancho máximo de la columna de lectura en píxeles. */
  lineWidth: number;
  showStatusBar: boolean;
  showToolbar: boolean;
  /** Últimos archivos abiertos (rutas absolutas), como máximo 10. */
  recentFiles: string[];
  /** Últimas carpetas abiertas (rutas absolutas), como máximo 10. */
  recentFolders: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  fontFamily: "sans",
  fontSize: 16,
  lineWidth: 720,
  showStatusBar: true,
  showToolbar: true,
  recentFiles: [],
  recentFolders: [],
};

/** Nodo del árbol de archivos de la carpeta de trabajo. */
export interface FileNode {
  name: string;
  /** Ruta absoluta en disco. */
  path: string;
  isDirectory: boolean;
  /** Solo presente en directorios. */
  children?: FileNode[];
}

/** Imagen pegada ya guardada en `assets/` junto al documento. */
export interface SavedImage {
  /** Nombre del archivo, p. ej. `imagen-20260102-030405.png`. */
  fileName: string;
  /** Ruta relativa al documento con separadores `/`, lista para Markdown. */
  relativePath: string;
  /** Ruta absoluta en disco. */
  path: string;
}

/** Encabezado extraído del documento para el panel de esquema. */
export interface OutlineItem {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  /** Posición inicial (inclusive) en el documento. */
  from: number;
  /** Posición final (exclusive) en el documento. */
  to: number;
}

/** Estado del documento activo en el frontend. */
export interface DocumentState {
  /** Ruta absoluta del archivo, o `null` si todavía no se ha guardado. */
  path: string | null;
  /** Contenido actual del editor. */
  content: string;
  /** Último contenido confirmado en disco; sirve para detectar cambios. */
  savedContent: string;
  /** `true` cuando `content` difiere de `savedContent`. */
  dirty: boolean;
}
