import { ManagerRequestReview } from "@/features/requests/ManagerRequestReview";

export default async function AppealReviewPage({params }:{params:Promise<{id:string}>}) {
  const { id } = await params;
  return <ManagerRequestReview requestId={id} key={id} />;
}
