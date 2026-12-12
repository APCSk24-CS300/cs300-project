import en from "@/messages/en.json";
import type { Messages } from "@/i18n/messages";
export type Highlight = {
  id: string;
  title: string;
  description: string;
  image: {
    src: string;
    alt: string;
  };
};

const HIGHLIGHT_IMAGES = [
  { id: "discover", src: "/images/landing/highlight-activities.png" },
  { id: "journey", src: "/images/landing/highlight-journey.png" },
  { id: "campus", src: "/images/landing/highlight-campus.png" },
] as const;

export function buildHighlights({ highlights }: Messages["landing"]): Highlight[] {
  return HIGHLIGHT_IMAGES.map(({ id, src }) => {
    const { title, description, imageAlt } = highlights.items[id];
    return { id, title, description, image: { src, alt: imageAlt } };
  });
}

export const HIGHLIGHTS_CONTENT = en.landing.highlights;
export const HIGHLIGHTS: Highlight[] = buildHighlights(en.landing);
