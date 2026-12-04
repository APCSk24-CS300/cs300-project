import { HUB_CONTENT } from "@/features/services";
import { UniversityLinks } from "@/features/services/components/UniversityLinks";

export const metadata = { title: `${HUB_CONTENT.title} | myHCMUS` };

type Props = { searchParams: Promise<{ manage?: string | string[] }> };

/**
 * University Links (UC-07), shared by every role; rendered inside the protected AppShell. An administrator manages the
 * links on this same page; `?manage=1` opens it in that view (the old /admin/services address redirects here).
 */
export default async function UniversityLinksPage({ searchParams }: Props) {
  const { manage } = await searchParams;
  return <UniversityLinks initialManage={manage === "1"} />;
}
