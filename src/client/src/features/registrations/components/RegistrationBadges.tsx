import { Badge } from "@/components/ui/Badge";
import { STATE_LABEL, STATUS_LABEL } from "@/features/registrations/config/content";
import type { RegistrationState, RegistrationStatus } from "@/features/registrations/types/registration";

const STATUS_TONE: Record<RegistrationStatus, "success" | "warning" | "neutral" | "info"> = {
  confirmed: "success",
  waitlisted: "warning",
  pending_approval: "info",
  cancelled: "neutral",
  rejected: "neutral",
};

const STATE_TONE: Record<RegistrationState, "success" | "warning" | "neutral" | "info"> = {
  open: "success",
  upcoming: "info",
  full: "warning",
  closed: "neutral",
};

/** A registration's status, with the waiting-list position when waitlisted. */
export function RegistrationStatusBadge({ status, queuePosition }: { status: RegistrationStatus; queuePosition?: number | null }) {
  return (
    <Badge tone={STATUS_TONE[status]} withDot>
      {STATUS_LABEL[status]}
      {status === "waitlisted" && queuePosition ? ` · position ${queuePosition}` : ""}
    </Badge>
  );
}

/** Whether registration is open, full, closed or opening soon. */
export function RegistrationStateBadge({ state }: { state: RegistrationState }) {
  return (
    <Badge tone={STATE_TONE[state]} withDot>
      {STATE_LABEL[state]}
    </Badge>
  );
}
