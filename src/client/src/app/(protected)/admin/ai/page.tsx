import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { AdminAiDashboard } from "@/features/admin-ai/components/AdminAiDashboard";

/** AI monitoring (specs/003 US3, T051): usage, cost against the budget, settings and per-user limits; links to the knowledge documents (T076). */
export default function AdminAiPage() {
  const t = useTranslations("pages.adminAi");
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={<Button variant="outline" href="/admin/ai/knowledge">{t("knowledge")}</Button>}
      />
      <AdminAiDashboard />
    </>
  );
}
