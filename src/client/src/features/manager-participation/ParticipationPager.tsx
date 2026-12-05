import { Pagination } from "@/components/ui/Pagination";
import type { ParticipationLocale } from "../participation-shared/locale";
import { attendanceMessages } from "./attendance-messages";

export function ParticipationPager({ page, totalPages, onChange, locale, disabled }: {
  page: number; totalPages: number; onChange: (page: number) => void; locale: ParticipationLocale; disabled?: boolean;
}) {
  if (totalPages <= 1) return null;
  const labels = attendanceMessages[locale];
  return <Pagination page={page} totalPages={totalPages} onPageChange={onChange} disabled={disabled}
    labels={{ navigation: locale === "vi" ? "Phân trang" : "Pagination", previous: labels.previous, next: labels.next, position: `${page} / ${totalPages}` }} />;
}
