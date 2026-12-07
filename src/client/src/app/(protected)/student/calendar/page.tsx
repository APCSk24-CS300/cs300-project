import { PageHeader } from "@/components/layout/PageHeader";
import { CalendarPageView } from "@/features/calendar/components/CalendarPageView";

export const metadata = { title: "My Calendar | myHCMUS" };

/** My Calendar (UC-15). */
export default function MyCalendarPage() {
  return (
    <>
      <PageHeader
        title="My Calendar"
        description="View your confirmed and waitlisted registrations and the activities you follow."
      />
      <CalendarPageView />
    </>
  );
}
