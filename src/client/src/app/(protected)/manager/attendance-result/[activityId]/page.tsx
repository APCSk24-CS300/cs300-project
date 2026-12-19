import { getLocale } from "next-intl/server";
import { AttendanceActivityView } from "@/features/manager-participation/AttendanceResultView";
import { readAttendanceQuery, type AttendanceQuery } from "@/features/manager-participation/attendance-navigation";

export default async function AttendanceActivityPage({ params, searchParams }: {
  params: Promise<{ activityId: string }>; searchParams: Promise<AttendanceQuery>;
}) {
  const [{ activityId }, query] = await Promise.all([params, searchParams]);
  return <AttendanceActivityView activityId={activityId} navigation={readAttendanceQuery(query, await getLocale())} />;
}
