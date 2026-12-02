import type { RegistrationState, RegistrationStatus } from "@/features/registrations/types/registration";

/** Copy of the Activity Registration screens. Rule failures use the API's own text (see toRegistrationProblem). */
export const REGISTRATION_CONTENT = {
  openActivities: {
    title: "Activities",
    description: "Activities open for registration. Open one to see its sessions and register.",
    emptyTitle: "No activities are open for registration",
    emptyDescription: "New activities appear here when their registration opens. Check back later.",
    errorTitle: "We couldn't load activities",
    errorDescription: "Please check your connection and try again.",
    listLabel: "Activities open for registration",
  },
  detail: {
    backLabel: "All activities",
    notFoundTitle: "This activity is not available",
    notFoundDescription: "It may have been removed or is not open to students.",
    errorTitle: "We couldn't load this activity",
    errorDescription: "Please try again.",
  },
  myRegistrations: {
    title: "My Registrations",
    description: "Your activity registrations and waiting-list places.",
    emptyTitle: "You have no registrations yet",
    emptyDescription: "Browse the activities that are open for registration and sign up.",
    emptyAction: "Browse activities",
    errorTitle: "We couldn't load your registrations",
    errorDescription: "Please try again.",
    listLabel: "Your registrations",
  },
  manager: {
    title: "Registration Management",
    description: "Registrations of the activities you manage.",
    noActivitiesTitle: "You are not assigned to any activity",
    noActivitiesDescription: "Registrations appear here once an administrator assigns you to an activity.",
    emptyTitle: "No registrations match",
    emptyDescription: "Try other filters, or wait for students to register.",
    errorTitle: "We couldn't load registrations",
    errorDescription: "Please try again.",
    tableCaption: "Registrations of the selected activity",
  },
  retry: "Try again",
} as const;

export const STATUS_LABEL: Record<RegistrationStatus, string> = {
  confirmed: "Confirmed",
  waitlisted: "Waitlisted",
  cancelled: "Cancelled",
  pending_approval: "Pending approval",
  rejected: "Rejected",
};

export const STATE_LABEL: Record<RegistrationState, string> = {
  open: "Open",
  upcoming: "Opens soon",
  full: "Full",
  closed: "Closed",
};
