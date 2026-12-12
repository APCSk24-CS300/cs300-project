import { getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { AboutPage } from "@/features/about/components/AboutPage";

export async function generateMetadata(): Promise<Metadata> {
  const [t, tAbout] = await Promise.all([getTranslations("pages.about"), getTranslations("about")]);
  return { title: t("metaTitle"), description: tAbout("lead") };
}

export default function PublicAboutPage() {
  return <AboutPage />;
}
