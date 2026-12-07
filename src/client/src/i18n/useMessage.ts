import { useTranslations } from "next-intl";
import { useCallback } from "react";
import { translateMessage, type Translate } from "./message";

/** Renders text that may be a message reference. */
export function useMessage() {
  const t = useTranslations();
  return useCallback(<T,>(value: T): T => translateMessage(t as unknown as Translate, value), [t]);
}
