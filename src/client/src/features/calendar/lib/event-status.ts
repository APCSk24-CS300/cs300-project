/**
 * The single source of truth for how a calendar event looks and which status it has.
 * Each status has its own fill and border (not only a hue) and its own label, so colour is never
 * the only signal. Classes use the app's theme tokens, so they follow the dark theme.
 */
export type EventStatus = "registered" | "following" | "open" | "past";

export type RegistrationState = "confirmed" | "pending" | "cancelled" | "rejected" | null;

interface StatusConfig {
  /** `calendar.status.<key>` message */
  labelKey: `status.${EventStatus}`;
  /** Chip and card styling. */
  chip: string;
  /** The small swatch beside a filter and the dot on the mobile week strip. */
  swatch: string;
  /** Order for sorting and for the filter row. */
  order: number;
}

export const STATUS_CONFIG: Record<EventStatus, StatusConfig> = {
  registered: {
    labelKey: "status.registered",
    chip: "border border-primary bg-primary text-on-primary",
    swatch: "border border-primary bg-primary",
    order: 0,
  },
  following: {
    labelKey: "status.following",
    chip: "border border-accent-gold bg-accent-gold/20 text-accent-gold-strong",
    swatch: "border border-accent-gold bg-accent-gold/40",
    order: 1,
  },
  open: {
    labelKey: "status.open",
    chip: "border border-dashed border-primary bg-surface text-primary",
    swatch: "border border-dashed border-primary bg-surface",
    order: 2,
  },
  past: {
    labelKey: "status.past",
    chip: "border border-transparent bg-surface-muted text-text-muted",
    swatch: "border border-border-subtle bg-surface-muted",
    order: 3,
  },
};

export const EVENT_STATUSES = (Object.keys(STATUS_CONFIG) as EventStatus[]).sort(
  (a, b) => STATUS_CONFIG[a].order - STATUS_CONFIG[b].order,
);

export interface StatusInput {
  end: Date;
  now: Date;
  registration: RegistrationState;
  followed: boolean;
  registrationOpen: boolean;
}

/**
 * past, then registered (confirmed or pending; a cancelled or rejected one does not count), then
 * following, then open. `null` means the event is not shown: registration closed and the student
 * neither registered nor follows it.
 */
export function deriveEventStatus({ end, now, registration, followed, registrationOpen }: StatusInput): EventStatus | null {
  if (end.getTime() < now.getTime()) return "past";
  if (registration === "confirmed" || registration === "pending") return "registered";
  if (followed) return "following";
  if (registrationOpen) return "open";
  return null;
}
