import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { AdminAiDashboard } from "@/features/admin-ai/components/AdminAiDashboard";

/** AI monitoring (specs/003 US3, T051): usage, cost against the budget, settings and per-user limits. */
export default function AdminAiPage() {
  const t = useTranslations("pages.adminAi");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <AdminAiDashboard />
    </>
  );
}
