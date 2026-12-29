import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { KnowledgeManager } from "@/features/admin-ai-knowledge/components/KnowledgeManager";

/** AI knowledge documents (specs/003 FR-037, T076): procedures, FAQ, hosting rules and the venue list the assistant answers from. */
export default function AdminAiKnowledgePage() {
  const t = useTranslations("pages.adminAiKnowledge");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} backHref="/admin/ai" backLabel={t("back")} />
      <KnowledgeManager />
    </>
  );
}
