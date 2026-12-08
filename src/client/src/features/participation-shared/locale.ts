import { formatVietnamDateTime } from "@/libs/format";

export type ParticipationLocale = "vi" | "en";

export function participationDevelopmentLanguage(preference?: string | null) {
  return process.env.NODE_ENV === "development" ? preference ?? undefined : undefined;
}

export async function participationPreviewLanguage(searchParams: Promise<{ lang?: string | string[] }>) {
  if (process.env.NODE_ENV !== "development") return undefined;
  const { lang } = await searchParams;
  return participationDevelopmentLanguage(typeof lang === "string" ? lang : undefined);
}

export function participationLocale(preference?: string | null): ParticipationLocale {
  return preference?.split("-")[0]?.toLowerCase() === "en" ? "en" : "vi";
}

export function participationInstant(value: string | null, locale: ParticipationLocale): string {
  if (!value) return "—";
  return formatVietnamDateTime(new Date(value), locale === "vi" ? "vi-VN" : "en-GB");
}
