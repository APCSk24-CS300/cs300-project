import { getTranslations } from "next-intl/server";
import { AssistantChat } from "@/features/assistant";

export async function generateMetadata() {
  const t = await getTranslations("assistant.content");
  return { title: `${t("title")} | myHCMUS` };
}

/**
 * The assistant for activity managers (specs/003 US6, T079): the same chat as students. The server decides what a
 * manager may ask: hosting rules, venues, their own activities as totals and criterion suggestions.
 */
export default function ManagerAssistantPage() {
  return <AssistantChat />;
}
