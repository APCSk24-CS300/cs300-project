import { ManagerRequestReview } from "@/features/requests/ManagerRequestReview";

export default async function AppealReviewPage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{lang?:string}>}) {
  const [{id},{lang}] = await Promise.all([params,searchParams]);
  return <ManagerRequestReview requestId={id} language={lang} key={id} />;
}
