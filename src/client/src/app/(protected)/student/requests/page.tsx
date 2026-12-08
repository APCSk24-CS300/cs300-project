import { StudentRequestList } from "@/features/requests/StudentRequestList";

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  return <StudentRequestList language={(await searchParams).lang} />;
}
