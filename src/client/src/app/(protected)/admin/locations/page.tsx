import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { LocationsView } from "@/features/reference-data/components/LocationsView";

/** Campuses, buildings and rooms (specs/011-admin-reference-data). */
export default function LocationsPage() {
  const t = useTranslations("pages.locations");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <LocationsView />
    </>
  );
}
