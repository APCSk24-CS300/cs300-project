import { getLocale } from "next-intl/server";
import { AttendanceSessionView } from "@/features/manager-participation/AttendanceSessionView";
import { readAttendanceQuery, type AttendanceQuery } from "@/features/manager-participation/attendance-navigation";

export default async function AttendanceSessionPage({ params, searchParams }: {
  params: Promise<{ activityId: string; sessionId: string }>; searchParams: Promise<AttendanceQuery>;
}) {
  const [{ activityId, sessionId }, query] = await Promise.all([params, searchParams]);
  return <AttendanceSessionView activityId={activityId} sessionId={sessionId} navigation={readAttendanceQuery(query, await getLocale())} />;
}
