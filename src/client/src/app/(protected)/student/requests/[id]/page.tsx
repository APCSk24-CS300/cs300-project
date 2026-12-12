import { StudentRequestDetail } from "@/features/requests/StudentRequestDetail";

export default async function RequestDetailPage({ params }: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <StudentRequestDetail key={id} requestId={id} />;
}
