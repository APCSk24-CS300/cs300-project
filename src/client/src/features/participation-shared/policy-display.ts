import { parseLocale } from "@/i18n/config";
import type { components } from "@/types/openapi.gen";

export type PolicyDisplayText = components["schemas"]["PolicyDisplayText"];

export function policyDisplay(
  locale: string,
  display: PolicyDisplayText | undefined,
  field: "label" | "description",
  fallback: string,
): string {
  return display?.[parseLocale(locale)]?.[field]?.trim() || fallback;
}
