import { es } from "./es";

/** Diccionarios disponibles. De momento solo español. */
export const dictionaries = { es } as const;

export type Locale = keyof typeof dictionaries;
export type Dictionary = typeof es;

export const defaultLocale: Locale = "es";

type Primitive = string | number | boolean | null | undefined;

type NestedKeyOf<T> = T extends Primitive
  ? never
  : {
      [K in keyof T & string]: T[K] extends Primitive ? K : `${K}.${NestedKeyOf<T[K]>}`;
    }[keyof T & string];

/** Claves de mensaje con notación de punto, p. ej. `"shell.headline"`. */
export type MessageKey = NestedKeyOf<Dictionary>;

function lookup(dictionary: Dictionary, key: MessageKey): unknown {
  return key.split(".").reduce<unknown>((node, part) => {
    if (node !== null && typeof node === "object" && Object.hasOwn(node, part)) {
      return (node as Record<string, unknown>)[part];
    }
    return undefined;
  }, dictionary);
}

/**
 * Devuelve el texto traducido para `key`.
 *
 * Si la clave no existe en el idioma indicado, recurre al idioma por defecto y,
 * como último recurso, devuelve la propia clave.
 */
export function t(key: MessageKey, locale: Locale = defaultLocale): string {
  const localized = lookup(dictionaries[locale], key);
  if (typeof localized === "string") {
    return localized;
  }

  const fallback = lookup(dictionaries[defaultLocale], key);
  return typeof fallback === "string" ? fallback : key;
}
