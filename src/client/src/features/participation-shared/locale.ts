import { formatVietnamDateTime } from "@/libs/format";

export type ParticipationLocale = "vi" | "en";

export function participationLocale(preference?: string | null): ParticipationLocale {
  return preference?.split("-")[0]?.toLowerCase() === "en" ? "en" : "vi";
}

export function participationInstant(value: string | null, locale: ParticipationLocale): string {
  if (!value) return "—";
  return formatVietnamDateTime(new Date(value), locale === "vi" ? "vi-VN" : "en-GB");
}
