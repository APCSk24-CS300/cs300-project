import { useTranslations } from "next-intl";
import type { RegistrationStatus } from "@/features/activities/types";
import { Badge } from "@/components/ui/Badge";

const STATUS_TONES = {
  open: "success",
  upcoming: "warning",
  closed: "neutral",
} as const;

type ActivityStatusBadgeProps = {
  status: RegistrationStatus;
};

export function ActivityStatusBadge({ status }: ActivityStatusBadgeProps) {
  const t = useTranslations("activities.registrationStatus");
  return (
    <Badge tone={STATUS_TONES[status]} withDot>
      {t(status)}
    </Badge>
  );
}
