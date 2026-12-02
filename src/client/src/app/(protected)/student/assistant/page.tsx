import { ASSISTANT_CONTENT, AssistantChat } from "@/features/assistant";

export const metadata = { title: `${ASSISTANT_CONTENT.title} | myHCMUS` };

/** UC-06 AI Student Assistant (student area); rendered inside the protected AppShell. */
export default function StudentAssistantPage() {
  return <AssistantChat />;
}
