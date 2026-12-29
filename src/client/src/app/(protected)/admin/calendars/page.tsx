import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { ProgramsCalendarsView } from "@/features/reference-data/components/ProgramsCalendarsView";

/** Programs and academic calendars (specs/011-admin-reference-data): which calendar each program follows, term by term. */
export default function CalendarsPage() {
  const t = useTranslations("pages.calendars");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <ProgramsCalendarsView />
    </>
  );
}
