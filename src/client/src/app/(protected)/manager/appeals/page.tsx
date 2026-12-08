import { ManagerRequestQueue } from "@/features/requests/ManagerRequestReview";

export default async function AppealQueuePage({searchParams}:{searchParams:Promise<{lang?:string}>}) {
  return <ManagerRequestQueue language={(await searchParams).lang} />;
}
