import { StudentRequestDetail } from "@/features/requests/StudentRequestDetail";

export default async function RequestDetailPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string }>;
}) {
  const [{ id }, { lang }] = await Promise.all([params, searchParams]);
  return <StudentRequestDetail key={id} requestId={id} language={lang} />;
}
