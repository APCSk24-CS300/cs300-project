import { AdministratorRequestAssignment } from "@/features/requests/RequestStaffSettings";

export default async function RequestAssignmentsPage({searchParams}:{searchParams:Promise<{lang?:string}>}) {
  return <AdministratorRequestAssignment language={(await searchParams).lang} />;
}
