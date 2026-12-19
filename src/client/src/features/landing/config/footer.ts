import type { NavigationLink } from "@/types/navigation";
import en from "@/messages/en.json";
import type { Messages } from "@/i18n/messages";

import { BRANDING } from "@/config/branding";
import type { FooterContent } from "@/types/site";
import { LANDING_NAV_LINKS } from "@/features/landing/config/nav";

export function buildFooter({ footer }: Messages["landing"], navLinks: NavigationLink[]): FooterContent {
  return {
    ...footer,
    phones: ["028 3835 4262"],
    email: "info@hcmus.edu.vn",
    // Also shown on /about, so section links name the landing page; "About Us" has its own page.
    quickLinks: navLinks.map((link) => ({ ...link, href: link.id === "about" ? BRANDING.aboutHref : `/${link.href}` })),
  };
}

export const FOOTER_CONTENT: FooterContent = buildFooter(en.landing, LANDING_NAV_LINKS);
