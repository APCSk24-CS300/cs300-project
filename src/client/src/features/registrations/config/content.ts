import { msg } from "@/i18n/message";
import en from "@/messages/en.json";
import type { RegistrationState, RegistrationStatus } from "@/features/registrations/types/registration";

/** Copy of the Activity Registration screens. Rule failures use the API's own text (see toRegistrationProblem). */
/** The English copy; components read the localized catalogue with the same shape (specs/009-i18n). */
export const REGISTRATION_CONTENT = en.registrations.content;

export const STATUS_LABEL: Record<RegistrationStatus, string> = {
  confirmed: msg("registrations.status.confirmed"),
  waitlisted: msg("registrations.status.waitlisted"),
  cancelled: msg("registrations.status.cancelled"),
  pending_approval: msg("registrations.status.pending_approval"),
  rejected: msg("registrations.status.rejected"),
};

export const STATE_LABEL: Record<RegistrationState, string> = {
  open: msg("registrations.state.open"),
  upcoming: msg("registrations.state.upcoming"),
  full: msg("registrations.state.full"),
  closed: msg("registrations.state.closed"),
};
