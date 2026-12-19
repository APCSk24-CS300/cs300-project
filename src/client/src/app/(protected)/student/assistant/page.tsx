import { getTranslations } from "next-intl/server";
import { AssistantChat } from "@/features/assistant";

export async function generateMetadata() {
  const t = await getTranslations("assistant.content");
  return { title: `${t("title")} | myHCMUS` };
}

/** UC-06 AI Student Assistant (student area); rendered inside the protected AppShell. */
export default function StudentAssistantPage() {
  return <AssistantChat />;
}
