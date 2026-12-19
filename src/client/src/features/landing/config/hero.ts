import en from "@/messages/en.json";
import type { Messages } from "@/i18n/messages";
export function buildHero({ hero }: Messages["landing"]) {
  const { imageAlt, ...text } = hero;
  return { ...text, activitiesHref: "#activities", image: { src: "/images/landing/hero.png", alt: imageAlt } };
}

export const HERO_CONTENT = buildHero(en.landing);
