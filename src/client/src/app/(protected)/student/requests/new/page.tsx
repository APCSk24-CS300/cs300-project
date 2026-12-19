import { RecognitionForm } from "@/features/requests/RecognitionForm";

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const {type} = await searchParams;
  const kind = type === "activity_score_appeal" || type === "non_activity_score_appeal" ? type : "external_recognition";
  return <RecognitionForm key={kind} kind={kind} />;
}
