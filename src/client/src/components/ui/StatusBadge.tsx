import { useTranslations } from "next-intl";
import { cn } from "@/libs/cn";

export type StatusValue =
  | "draft"
  | "published"
  | "open"
  | "upcoming"
  | "closed"
  | "ongoing"
  | "completed"
  | "cancelled"
  | "pending"
  | "approved"
  | "rejected"
  | "attended"
  | "absent"
  | "waitlisted"
  | "submitted"
  | "under_review"
  | "resolved"
  | "active"
  | "inactive";

const STATUS_STYLES: Record<StatusValue, { bg: string; text: string; dot: string }> = {
  draft: { bg: "bg-surface-muted", text: "text-neutral-status", dot: "bg-neutral-status" },
  published: { bg: "bg-info-surface", text: "text-info", dot: "bg-info" },
  open: { bg: "bg-success/10", text: "text-success", dot: "bg-success" },
  upcoming: { bg: "bg-warning/10", text: "text-warning", dot: "bg-warning" },
  closed: { bg: "bg-surface-muted", text: "text-neutral-status", dot: "bg-neutral-status" },
  ongoing: { bg: "bg-info-surface", text: "text-info", dot: "bg-info" },
  completed: { bg: "bg-success/10", text: "text-success", dot: "bg-success" },
  cancelled: { bg: "bg-danger-surface", text: "text-danger", dot: "bg-danger" },
  pending: { bg: "bg-warning/10", text: "text-warning", dot: "bg-warning" },
  approved: { bg: "bg-success/10", text: "text-success", dot: "bg-success" },
  rejected: { bg: "bg-danger-surface", text: "text-danger", dot: "bg-danger" },
  attended: { bg: "bg-success/10", text: "text-success", dot: "bg-success" },
  absent: { bg: "bg-danger-surface", text: "text-danger", dot: "bg-danger" },
  waitlisted: { bg: "bg-warning/10", text: "text-warning", dot: "bg-warning" },
  submitted: { bg: "bg-info-surface", text: "text-info", dot: "bg-info" },
  under_review: { bg: "bg-info-surface", text: "text-info", dot: "bg-info" },
  resolved: { bg: "bg-success/10", text: "text-success", dot: "bg-success" },
  active: { bg: "bg-success/10", text: "text-success", dot: "bg-success" },
  inactive: { bg: "bg-surface-muted", text: "text-neutral-status", dot: "bg-neutral-status" },
};

type StatusBadgeProps = {
  status: StatusValue;
  label?: string;
  className?: string;
};

/** Unified status pill driven by theme status tokens (color + dot + text). */
export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const t = useTranslations("status");
  const style = STATUS_STYLES[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-xs font-semibold",
        style.bg,
        style.text,
        className,
      )}
    >
      <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", style.dot)} />
      <span>{label ?? t(status)}</span>
    </span>
  );
}
