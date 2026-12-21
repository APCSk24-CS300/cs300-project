import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { ConfigurationView } from "@/features/admin-config/components/ConfigurationView";
import { AdminReferenceData } from "@/features/admin-reference/components/AdminReferenceData";

/** System Configuration (UC-30): criteria with their ranges, and activity categories. */
export default function ConfigurationPage() {
  const t = useTranslations("pages.configuration");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <ConfigurationView />
      <AdminReferenceData />
    </>
  );
}
