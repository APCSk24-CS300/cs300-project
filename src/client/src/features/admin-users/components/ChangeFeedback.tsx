"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import { useAccountMutation } from "@/features/admin-users/hooks/useAccount";

/** The reason for an administration change is required and goes to the audit trail (BR-ADM-03). */
export function useReason() {
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const error = touched && !reason.trim() ? "Enter the reason for this change" : undefined;
  return {
    reason,
    setReason,
    touched,
    setTouched,
    error,
    valid: reason.trim().length > 0,
    reset: () => {
      setReason("");
      setTouched(false);
    },
  };
}

/** One change at a time (pending, no double submit) with the conflict and error feedback of UC-29 A8 and A9. */
export function useChange(onConflict: () => void) {
  const mutation = useAccountMutation();
  const error = mutation.error;
  const conflict = isApiError(error) && error.code === "PRECONDITION_FAILED";
  const message = error && !conflict ? toUserMessage(error, "manageAccount") : null;
  return {
    ...mutation,
    conflict,
    message,
    reload: () => {
      mutation.clearError();
      onConflict();
    },
  };
}

/** "Changed by someone else" with a way to load the latest values, or the mapped error message. */
export function ChangeErrors({ change }: { change: ReturnType<typeof useChange> }) {
  if (change.conflict) {
    return (
      <Alert variant="warning" title="Changed by someone else">
        <span>Another administrator changed this. </span>
        <button type="button" className="font-semibold underline" onClick={change.reload}>
          Load the latest values
        </button>
        <span> and review them before trying again.</span>
      </Alert>
    );
  }
  return change.message ? <Alert variant="error">{change.message}</Alert> : null;
}
