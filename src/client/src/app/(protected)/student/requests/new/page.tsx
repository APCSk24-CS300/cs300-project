import { RecognitionForm } from "@/features/requests/RecognitionForm";

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ type?: string; semesterId?: string }> }) {
  const {type, semesterId} = await searchParams;
  const kind = type === "activity_score_appeal" || type === "non_activity_score_appeal" ? type : "external_recognition";
  const initialSemesterId = kind !== "external_recognition" && typeof semesterId === "string" && /^\d{1,10}$/.test(semesterId) ? semesterId : "";
  return <RecognitionForm key={kind + ":" + initialSemesterId} kind={kind} initialSemesterId={initialSemesterId} />;
}
