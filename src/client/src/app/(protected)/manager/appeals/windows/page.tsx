import { FacultyAppealWindows } from "@/features/requests/RequestStaffSettings";

export default async function FacultyWindowsPage({searchParams}:{searchParams:Promise<{lang?:string}>}) {
  return <FacultyAppealWindows language={(await searchParams).lang} />;
}
