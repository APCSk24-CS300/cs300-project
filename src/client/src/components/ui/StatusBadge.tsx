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

const STATUS_STYLES: Record<StatusValue, { bg: string; text: string; dot: string; label: string }> = {
  draft: { bg: "bg-surface-muted", text: "text-neutral-status", dot: "bg-neutral-status", label: "Draft" },
  published: { bg: "bg-info-surface", text: "text-info", dot: "bg-info", label: "Published" },
  open: { bg: "bg-success/10", text: "text-success", dot: "bg-success", label: "Open" },
  upcoming: { bg: "bg-warning/10", text: "text-warning", dot: "bg-warning", label: "Upcoming" },
  closed: { bg: "bg-surface-muted", text: "text-neutral-status", dot: "bg-neutral-status", label: "Closed" },
  ongoing: { bg: "bg-info-surface", text: "text-info", dot: "bg-info", label: "Ongoing" },
  completed: { bg: "bg-success/10", text: "text-success", dot: "bg-success", label: "Completed" },
  cancelled: { bg: "bg-danger-surface", text: "text-danger", dot: "bg-danger", label: "Cancelled" },
  pending: { bg: "bg-warning/10", text: "text-warning", dot: "bg-warning", label: "Pending" },
  approved: { bg: "bg-success/10", text: "text-success", dot: "bg-success", label: "Approved" },
  rejected: { bg: "bg-danger-surface", text: "text-danger", dot: "bg-danger", label: "Rejected" },
  attended: { bg: "bg-success/10", text: "text-success", dot: "bg-success", label: "Attended" },
  absent: { bg: "bg-danger-surface", text: "text-danger", dot: "bg-danger", label: "Absent" },
  waitlisted: { bg: "bg-warning/10", text: "text-warning", dot: "bg-warning", label: "Waitlisted" },
  submitted: { bg: "bg-info-surface", text: "text-info", dot: "bg-info", label: "Submitted" },
  under_review: { bg: "bg-info-surface", text: "text-info", dot: "bg-info", label: "Under review" },
  resolved: { bg: "bg-success/10", text: "text-success", dot: "bg-success", label: "Resolved" },
  active: { bg: "bg-success/10", text: "text-success", dot: "bg-success", label: "Active" },
  inactive: { bg: "bg-surface-muted", text: "text-neutral-status", dot: "bg-neutral-status", label: "Inactive" },
};

type StatusBadgeProps = {
  status: StatusValue;
  label?: string;
  className?: string;
};

/** Unified status pill driven by theme status tokens (color + dot + text). */
export function StatusBadge({ status, label, className }: StatusBadgeProps) {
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
      <span>{label ?? style.label}</span>
    </span>
  );
}
