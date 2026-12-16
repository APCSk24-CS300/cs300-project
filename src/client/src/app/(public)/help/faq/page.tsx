import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { HelpPage } from "@/features/help/components/HelpPage";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("helpPages.faq");
  return { title: t("metaTitle"), description: t("description") };
}

export default function HelpFaqPage() {
  return <HelpPage topic="faq" />;
}
