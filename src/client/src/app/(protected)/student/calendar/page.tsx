import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { CalendarPage } from "@/features/calendar/components/CalendarPage";

export async function generateMetadata() {
  const t = await getTranslations("calendar");
  return { title: t("pageTitle") };
}

/** My Calendar (UC-15). The state of the view lives in the address, which needs a Suspense boundary. */
export default function MyCalendarPage() {
  return (
    <Suspense>
      <CalendarPage />
    </Suspense>
  );
}
