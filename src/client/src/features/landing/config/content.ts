import type { Messages } from "@/i18n/messages";
import { buildFooter } from "@/features/landing/config/footer";
import { buildGuides } from "@/features/landing/config/guides";
import { buildHero } from "@/features/landing/config/hero";
import { buildHighlights } from "@/features/landing/config/highlights";
import { buildNavLinks } from "@/features/landing/config/nav";

/** Everything the landing and about pages show, in the language of the given catalogue (specs/009-i18n). */
export function buildLandingContent(landing: Messages["landing"]) {
  const navLinks = buildNavLinks(landing);
  return {
    skipToContent: landing.skipToContent,
    hero: buildHero(landing),
    highlightsContent: landing.highlights,
    highlights: buildHighlights(landing),
    help: landing.help,
    guides: buildGuides(landing),
    services: landing.services,
    navLinks,
    footer: buildFooter(landing, navLinks),
  };
}
