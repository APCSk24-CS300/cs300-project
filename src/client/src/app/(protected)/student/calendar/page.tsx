import { Suspense } from "react";
import { CalendarPage } from "@/features/calendar/components/CalendarPage";

export const metadata = { title: "Calendar | myHCMUS" };

/** My Calendar (UC-15). The state of the view lives in the address, which needs a Suspense boundary. */
export default function MyCalendarPage() {
  return (
    <Suspense>
      <CalendarPage />
    </Suspense>
  );
}
