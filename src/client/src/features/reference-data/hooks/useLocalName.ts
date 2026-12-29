"use client";

import { useLocale } from "next-intl";
import { useCallback } from "react";
import { localizedName } from "@/libs/localized-name";

/** The name of a bilingual item in the language of the interface (vi → en → code fallback). */
export function useLocalName() {
  const locale = useLocale();
  return useCallback(
    (item: { nameVi?: string | null; nameEn?: string | null; code?: string | null; name?: string }) =>
      localizedName({ vi: item.nameVi, en: item.nameEn }, locale, item.code, item.name),
    [locale],
  );
}
