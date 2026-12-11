import { getLocale } from "next-intl/server";
import { AttendanceResultView } from "@/features/manager-participation/AttendanceResultView";
import { readAttendanceQuery, type AttendanceQuery } from "@/features/manager-participation/attendance-navigation";

export default async function AttendanceResultPage({ searchParams }: { searchParams: Promise<AttendanceQuery> }) {
  return <AttendanceResultView navigation={readAttendanceQuery(await searchParams, await getLocale())} />;
}
