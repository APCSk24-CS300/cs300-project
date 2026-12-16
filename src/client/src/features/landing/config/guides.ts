import en from "@/messages/en.json";
import type { Messages } from "@/i18n/messages";
export type GuideEntry = {
  id: string;
  title: string;
  subtitle: string;
  href: string | null;
  available: boolean;
};

const GUIDE_IDS = ["getting-started", "activities", "training-score", "faq"] as const;

export function buildGuides({ help }: Messages["landing"]): GuideEntry[] {
  return GUIDE_IDS.map((id) => ({
    id,
    ...help.guides[id],
    href: `/help/${id}`,
    available: true,
  }));
}

export const HELP_CONTENT = en.landing.help;
export const GUIDES: GuideEntry[] = buildGuides(en.landing);
