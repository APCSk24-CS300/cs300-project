import en from "@/messages/en.json";
import vi from "@/messages/vi.json";
import type { Locale } from "./config";

export type Messages = typeof en;

type Tree = { [key: string]: string | Tree };

/** Lays `over` on `base`, so a text missing from `over` is still shown (in English). */
export function withFallback(base: Tree, over: Tree): Tree {
  const result: Tree = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const under = result[key];
    result[key] = typeof value === "object" && typeof under === "object" ? withFallback(under, value) : value;
  }
  return result;
}

export function messagesFor(locale: Locale): Messages {
  return locale === "vi" ? (withFallback(en as unknown as Tree, vi as unknown as Tree) as unknown as Messages) : en;
}
