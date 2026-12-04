import type { ReactNode } from "react";
import { Alert, type AlertVariant } from "@/components/ui/Alert";
import type { SignOutReason } from "@/features/auth/types/auth";

const NOTICES: Record<SignOutReason, { variant: AlertVariant; text: string }> = {
  "signed-out": { variant: "info", text: "You have been signed out." },
  "logout-unconfirmed": {
    variant: "warning",
    text: "You have been signed out on this device, but we could not confirm it with the server.",
  },
  expired: { variant: "info", text: "Your session has expired. Please sign in again." },
  disabled: { variant: "error", text: "This account is disabled. Contact the administrator." },
  "role-missing": { variant: "error", text: "This account cannot be signed in. Contact the administrator." },
};

const VARIANT_ICONS: Record<AlertVariant, ReactNode> = {
  info: (
    <svg viewBox="0 0 20 20" fill="currentColor" className="size-4.5">
      <path
        fillRule="evenodd"
        d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-7-4a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM9 9a.75.75 0 0 0 0 1.5h.253a.25.25 0 0 1 .244.304l-.459 2.066A1.75 1.75 0 0 0 10.747 15H11a.75.75 0 0 0 0-1.5h-.253a.25.25 0 0 1-.244-.304l.459-2.066A1.75 1.75 0 0 0 9.253 9H9Z"
        clipRule="evenodd"
      />
    </svg>
  ),
  success: (
    <svg viewBox="0 0 20 20" fill="currentColor" className="size-4.5">
      <path
        fillRule="evenodd"
        d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.857-9.809a.75.75 0 0 0-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 1 0-1.06 1.061l2.5 2.5a.75.75 0 0 0 1.137-.089l4-5.5Z"
        clipRule="evenodd"
      />
    </svg>
  ),
  warning: (
    <svg viewBox="0 0 20 20" fill="currentColor" className="size-4.5">
      <path
        fillRule="evenodd"
        d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 6a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 6Zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
        clipRule="evenodd"
      />
    </svg>
  ),
  error: (
    <svg viewBox="0 0 20 20" fill="currentColor" className="size-4.5">
      <path
        fillRule="evenodd"
        d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-8-5a.75.75 0 0 1 .75.75v4.5a.75.75 0 0 1-1.5 0v-4.5A.75.75 0 0 1 10 5Zm0 10a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
        clipRule="evenodd"
      />
    </svg>
  ),
};

export function isSignOutReason(value: unknown): value is SignOutReason {
  return typeof value === "string" && value in NOTICES;
}

/** Notice on /login for `?reason=` (FR-007, FR-016, FR-018, FR-018a). */
export function LogoutNotice({ reason }: { reason?: string }) {
  if (!isSignOutReason(reason)) {
    return null;
  }
  const notice = NOTICES[reason];
  return (
    <Alert variant={notice.variant} icon={VARIANT_ICONS[notice.variant]}>
      {notice.text}
    </Alert>
  );
}
