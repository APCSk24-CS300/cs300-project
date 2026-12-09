import { RecognitionForm } from "@/features/requests/RecognitionForm";

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ lang?: string; type?: string }> }) {
  const {lang,type} = await searchParams;
  const kind = type === "activity_score_appeal" || type === "non_activity_score_appeal" ? type : "external_recognition";
  return <RecognitionForm key={kind} kind={kind} language={lang} />;
}
