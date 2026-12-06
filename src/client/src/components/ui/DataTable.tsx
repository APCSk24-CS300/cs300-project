import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { useMessage } from "@/i18n/useMessage";
import { cn } from "@/libs/cn";
import { Skeleton } from "@/components/ui/Skeleton";
import { ProgressSignal } from "@/components/ui/progress/ProgressSignal";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
}

type DataTableProps<T> = {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  /** Rendered full width instead of rows (EmptyState / ErrorState). */
  empty?: ReactNode;
  error?: ReactNode;
  skeletonRows?: number;
  /** Makes the whole row clickable. Keep a real link in one cell for keyboard users; clicks on links and buttons inside the row are left alone. */
  onRowClick?: (row: T) => void;
};

/** Semantic table with the shared loading / empty / error presentations (FR-026). */
export function DataTable<T>({ caption, columns, rows, rowKey, loading = false, empty, error, skeletonRows = 5, onRowClick }: DataTableProps<T>) {
  const t = useTranslations("common");
  // Captions and headers may be message references (module-level column lists, specs/009-i18n).
  const tm = useMessage();
  const body = error ? (
    <tr>
      <td colSpan={columns.length} className="p-6">
        {error}
      </td>
    </tr>
  ) : loading ? (
    Array.from({ length: skeletonRows }, (_, i) => (
      <tr key={`skeleton-${i}`} aria-hidden="true" className="border-t border-divider">
        {columns.map((column) => (
          <td key={column.key} className="px-5 py-4">
            <Skeleton className="h-5 w-full" />
          </td>
        ))}
      </tr>
    ))
  ) : rows.length === 0 && empty ? (
    <tr>
      <td colSpan={columns.length} className="p-6">
        {empty}
      </td>
    </tr>
  ) : (
    rows.map((row) => (
      <tr
        key={rowKey(row)}
        className={cn("animate-fade-in border-t border-divider transition-colors hover:bg-info-surface/60", onRowClick && "cursor-pointer")}
        onClick={
          onRowClick
            ? (e) => {
                if ((e.target as HTMLElement).closest("a, button, input, select, textarea, label")) return;
                onRowClick(row);
              }
            : undefined
        }
      >
        {columns.map((column) => (
          <td key={column.key} className={cn("px-5 py-4 align-middle text-[0.9375rem] text-heading", column.className)}>
            {column.cell(row)}
          </td>
        ))}
      </tr>
    ))
  );

  return (
    <div className="overflow-x-auto rounded-2xl border border-divider bg-surface shadow-card">
      <table className="w-full min-w-[640px] border-collapse text-left" aria-busy={loading || undefined}>
        <caption className="sr-only">{tm(caption)}</caption>
        <thead className="sticky top-0 z-10 border-b border-divider bg-surface-muted/95 backdrop-blur-xs">
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cn("px-5 py-3.5 text-[0.8125rem] font-semibold uppercase tracking-wider text-text-muted", column.className)}
              >
                {tm(column.header)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{body}</tbody>
      </table>
      {loading ? <span className="sr-only" role="status">{t("loading")}</span> : null}
      {loading ? <ProgressSignal /> : null}
    </div>
  );
}
