import en from "@/messages/en.json";

/** Who built the site and whose school it is, in one place (specs/008-user-settings, D-032). The words are in the message catalogues. */
export const BRANDING = {
  /** English wording, for code outside rendering; screens translate `shell.creditLine`. */
  creditLine: en.shell.creditLine,
  aboutHref: "/about",
  school: {
    logo: { src: "/images/hcmus-logo.svg", alt: en.shell.schoolLogoAlt, width: 530, height: 436 },
  },
} as const;
