import en from "@/messages/en.json";
import type { Messages } from "@/i18n/messages";
import type { NavigationLink } from "@/types/navigation";

const SECTION_LINKS = ["home", "about", "activities", "services", "help"] as const;

export function buildNavLinks({ nav }: Messages["landing"]): NavigationLink[] {
  return SECTION_LINKS.map((id) => ({ id, label: nav[id], href: `#${id}` }));
}

export const LANDING_NAV_LINKS: NavigationLink[] = buildNavLinks(en.landing);
