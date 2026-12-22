import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { AiFlagQueue } from "@/features/admin-ai-flags/components/AiFlagQueue";

/** AI flag review (FR-033): questions the assistant blocked and saved, with the three review actions. */
export default function AiFlagsPage() {
  const t = useTranslations("pages.aiFlags");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <AiFlagQueue />
    </>
  );
}
