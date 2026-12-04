import { BRANDING } from "@/config/branding";
import type { FooterContent } from "@/types/site";
import { LANDING_NAV_LINKS } from "@/features/landing/config/nav";

export const FOOTER_CONTENT: FooterContent = {
  brandDescription:
    "A platform for extracurricular activities and student training scores at HCMUS.",
  contactHeading: "Contact",
  address: "227 Nguyen Van Cu, Ward 4, District 5, Ho Chi Minh City",
  phones: ["028 3835 4262"],
  email: "info@hcmus.edu.vn",
  quickLinksHeading: "Quick links",
  // Also shown on /about, so section links name the landing page; "About Us" has its own page.
  quickLinks: LANDING_NAV_LINKS.map((link) => ({ ...link, href: link.id === "about" ? BRANDING.aboutHref : `/${link.href}` })),
  copyrightLabel: "myHCMUS. All rights reserved.",
};
