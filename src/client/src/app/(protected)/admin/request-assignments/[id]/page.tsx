import { AdministratorRequestAssignment } from "@/features/requests/RequestStaffSettings";

export default async function RequestAssignmentPage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{lang?:string}>}) {
  const [{id},{lang}] = await Promise.all([params,searchParams]);
  return <AdministratorRequestAssignment requestId={id} language={lang} key={id} />;
}
