import type { Messages } from "./messages";

/**
 * Text chosen outside React (libs, schemas, mappers, hooks) travels as a reference and is translated
 * while rendering, so it follows a language change. Only strings made by `msg` are ever translated:
 * server explanations and database content pass through unchanged (specs/009-i18n, contracts/messages.md).
 */

type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type MessageKey = Leaves<Messages>;
export type MessageValues = Record<string, string | number>;
export type Translate = (key: MessageKey, values?: MessageValues) => string;

const PREFIX = "i18n::";

export function msg(key: MessageKey, values?: MessageValues): string {
  return PREFIX + JSON.stringify(values ? [key, values] : [key]);
}

export function isMessage(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(PREFIX);
}

/** Translates a reference (and references among its values); anything else is returned as it is. */
export function translateMessage<T>(t: Translate, value: T): T {
  if (!isMessage(value)) return value;
  const [key, values] = JSON.parse((value as string).slice(PREFIX.length)) as [MessageKey, MessageValues?];
  const resolved = values
    ? Object.fromEntries(Object.entries(values).map(([name, entry]) => [name, translateMessage(t, entry)]))
    : undefined;
  return t(key, resolved) as T;
}
