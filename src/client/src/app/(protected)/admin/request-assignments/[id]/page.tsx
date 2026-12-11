import { AdministratorRequestAssignment } from "@/features/requests/RequestStaffSettings";

export default async function RequestAssignmentPage({params }:{params:Promise<{id:string}>}) {
  const { id } = await params;
  return <AdministratorRequestAssignment requestId={id} key={id} />;
}
