import { render, renderHook, screen } from "@testing-library/react";
import { createTranslator, useTranslations } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import vi from "@/messages/vi.json";
import { DEFAULT_LOCALE, parseLocale } from "./config";
import { msg, translateMessage, type Translate } from "./message";
import { messagesFor, withFallback } from "./messages";
import { useMessage } from "./useMessage";

type Tree = { [key: string]: string | Tree };

function entries(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string" ? [[`${prefix}${key}`, value] as [string, string]] : entries(value, `${prefix}${key}.`),
  );
}

/** Argument names of an ICU message, ignoring the words inside plural branches. */
const argumentsOf = (text: string) => [...new Set([...text.matchAll(/\{\s*(\w+)\s*(?=[,}])/g)].map((m) => m[1]))].sort();

describe("message catalogues (FR-001, SC-002)", () => {
  const english = new Map(entries(en as unknown as Tree));
  const vietnamese = new Map(entries(vi as unknown as Tree));

  it("have identical key sets", () => {
    expect([...vietnamese.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it("leave no text empty", () => {
    expect([...english, ...vietnamese].filter(([, text]) => text.trim() === "")).toEqual([]);
  });

  it("every entry formats, and uses no argument the English one does not pass", () => {
    for (const [locale, catalogue] of [["en", en], ["vi", vi]] as const) {
      const t = createTranslator({
        locale,
        messages: catalogue,
        onError: (error) => {
          throw error;
        },
      }) as unknown as Translate;
      for (const [key, text] of entries(catalogue as unknown as Tree)) {
        const source = argumentsOf(english.get(key) ?? "");
        expect(argumentsOf(text).filter((name) => !source.includes(name)), `${locale} ${key}`).toEqual([]);
        if (!text.includes("<")) {
          expect(() => t(key as never, Object.fromEntries(source.map((name) => [name, 2]))), `${locale} ${key}`).not.toThrow();
        }
      }
    }
  });
});

describe("locale and fallback", () => {
  it("defaults to Vietnamese when the locale is missing or invalid", () => {
    expect(DEFAULT_LOCALE).toBe("vi");
    expect(parseLocale("vi")).toBe("vi");
    expect(parseLocale("en")).toBe("en");

    for (const value of [undefined, "", "fr", "VI", 3]) {
      expect(parseLocale(value)).toBe("vi");
    }
  });

  it("shows the English text where Vietnamese is missing (FR-012)", () => {
    expect(withFallback({ a: { b: "B", c: "C" } }, { a: { b: "Bê" } })).toEqual({ a: { b: "Bê", c: "C" } });
  });

  it("reports a missing key during tests", () => {
    function Broken() {
      const t = useTranslations();
      return <p>{t("common.noSuchKey" as never)}</p>;
    }
    expect(() => render(<Broken />)).toThrow(/MISSING_MESSAGE/);
  });
});

describe("message references", () => {
  const t = createTranslator({ locale: "vi", messages: messagesFor("vi") }) as unknown as Translate;

  it("translates references, including references among the values", () => {
    expect(translateMessage(t, msg("common.retry"))).toBe("Thử lại");
    expect(translateMessage(t, msg("language.changed", { name: msg("common.cancel") }))).toBe("Đã chuyển ngôn ngữ sang Hủy.");
  });

  it("never treats other text, such as database content, as a key (FR-008, FR-009)", () => {
    for (const text of ["common.retry", "Blood donation day", "{name}", ""]) expect(translateMessage(t, text)).toBe(text);
  });

  it("renders through the hook", () => {
    const { result } = renderHook(() => useMessage());
    expect(result.current(msg("common.retry"))).toBe("Try again");
    expect(result.current(undefined)).toBeUndefined();
    expect(screen.queryByText("Try again")).toBeNull();
  });
});
