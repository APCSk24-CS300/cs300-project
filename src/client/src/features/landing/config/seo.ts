import en from "@/messages/en.json";
import type { Messages } from "@/i18n/messages";
import type { Metadata } from "next";

export function buildLandingMetadata({ seo }: Messages["landing"]): Metadata {
  const { title, description, imageAlt } = seo;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: [{ url: "/images/landing/hero.png", width: 1303, height: 814, alt: imageAlt }],
      type: "website",
    },
  };
}

export const LANDING_METADATA: Metadata = buildLandingMetadata(en.landing);
