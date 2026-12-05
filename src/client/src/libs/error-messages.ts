import { isApiError, type ApiErrorCode } from "@/libs/api-client";

/** The ONLY place where error codes become user-facing copy (spec FR-011). */
export type ErrorContext =
  | "login"
  | "logout"
  | "changePassword"
  | "createAccount"
  /** UC-29 edits of an existing account, its role and status, and role permissions. */
  | "manageAccount"
  | "load"
  /** University Services Hub reads (UC-07). */
  | "hub"
  /** Service-link administration (BR-ADM-01): 409 / 412 / 404 copy. */
  | "manageServiceLink"
  /** UC-03 phone number save (A5): 409 duplicate. */
  | "profilePhone"
  /** UC-03 avatar upload (A8 / A9): the saved picture is always kept. */
  | "avatarUpload"
  /** UC-03 avatar removal (A9). */
  | "avatarRemove"
  /** UC-06 AI Student Assistant question (ai-chat-api.md: 400 / 403 / 429 / 503). */
  | "aiChat";

const UNAVAILABLE = "The service is unavailable. Please try again.";

/** Service-link administration copy (spec 004 US3 #4, #5). */
const SERVICE_LINK_MESSAGES: Partial<Record<ApiErrorCode, string>> = {
  DUPLICATE_VALUE: "A service with this name already exists.",
  PRECONDITION_FAILED: "This link was changed by someone else. Reload to see the latest version, then try again.",
  NOT_FOUND: "This link no longer exists. Reload to see the current list.",
};

/** UC-03 copy (plan 006 §5). The BE answers 409 for both a taken phone number and an avatar race. */
const PROFILE_MESSAGES: Partial<Record<ErrorContext, Partial<Record<ApiErrorCode, string>> & { fallback: string }>> = {
  profilePhone: {
    DUPLICATE_VALUE: "This phone number is already used by another account.",
    fallback: "Your phone number could not be saved. Please try again.",
  },
  avatarUpload: {
    UNSUPPORTED_FILE: "Choose a JPG or PNG image up to 10 MB. Your saved picture is unchanged.",
    DUPLICATE_VALUE: "Your picture changed while saving. Your saved picture is unchanged. Please retry.",
    fallback: "Picture could not be saved. Your saved picture is unchanged. Please retry.",
  },
  avatarRemove: {
    DUPLICATE_VALUE: "Your picture changed while removing. Please retry.",
    fallback: "Picture could not be removed. Please retry.",
  },
};

/** UC-06 copy. The BE sends 429 (rate limit, `Retry-After`) and 503 (AI down or out of quota). */
function aiChatMessage(error: { status: number; code: ApiErrorCode; retryAfterSeconds?: number }): string {
  if (error.status === 429) {
    const seconds = error.retryAfterSeconds;
    return seconds !== undefined && Number.isFinite(seconds) && seconds > 0
      ? `You're sending messages too quickly. Try again in ${Math.ceil(seconds)} seconds.`
      : "You're sending messages too quickly. Please wait a moment and try again.";
  }
  if (error.code === "FORBIDDEN") return "Your account can't use the AI Student Assistant.";
  if (error.code === "VALIDATION_FAILED") return "This message couldn't be sent. Keep it under 2,000 characters and try again.";
  return "The assistant is temporarily unavailable. Please try again later.";
}

function formatRetryTime(retryAfterSeconds: number | undefined): string | null {
  if (retryAfterSeconds === undefined || !Number.isFinite(retryAfterSeconds)) {
    return null;
  }
  const at = new Date(Date.now() + retryAfterSeconds * 1000);
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
}

const MESSAGES: Partial<Record<ApiErrorCode, string>> = {
  INVALID_CREDENTIALS: "Email or password is incorrect.",
  ACCOUNT_DISABLED: "This account is disabled. Contact the administrator.",
  ROLE_MISSING: "This account cannot be signed in. Contact the administrator.",
  UNAUTHENTICATED: "Your session has expired. Please sign in again.",
  FORBIDDEN: "You don't have permission to do this.",
  NOT_FOUND: "The requested item could not be found.",
  CURRENT_PASSWORD_INCORRECT: "Current password is incorrect.",
  DUPLICATE_VALUE: "This value is already in use.",
  ROLE_POLICY_VIOLATION:
    "This role assignment is not allowed. Student number and faculty can only be set for student accounts.",
  PASSWORD_CHANGE_REQUIRED: "Set a new password before continuing.",
  PRECONDITION_FAILED: "This item was changed by someone else. Reload and review it again.",
  POLICY_VERSION_IMMUTABLE: "That rule version is already used by awards and cannot be changed.",
  UNSUPPORTED_FILE: "This file cannot be used. Upload a valid CSV or XLSX file with the expected columns.",
  IMPORT_EXPIRED: "This import expired or the data changed since it was checked. Upload the file again.",
  SELF_PROTECTION: "You cannot disable or demote your own account.",
  LAST_ADMINISTRATOR: "This is the only active administrator, so it cannot be disabled or demoted.",
  PERMISSION_NOT_ALLOWED_FOR_ROLE: "This role cannot hold one of the selected permissions.",
  ADMINISTRATORS_MANAGE_REQUIRED: "Only an administrator who can manage administrators may do this.",
  LAST_PERMISSION_HOLDER: "No active administrator would keep one of the protected permissions, so this change is refused.",
  CATEGORY_IN_USE: "This category is used by activities, so it cannot be removed.",
  NETWORK_ERROR: UNAVAILABLE,
  SERVICE_UNAVAILABLE: UNAVAILABLE,
  UNKNOWN: UNAVAILABLE,
};

export function toUserMessage(error: unknown, context: ErrorContext): string {
  if (!isApiError(error)) {
    return UNAVAILABLE;
  }

  if (error.code === "ACCOUNT_LOCKED") {
    const time = formatRetryTime(error.retryAfterSeconds);
    return time
      ? `Too many failed attempts. Try again after ${time}.`
      : "Too many failed attempts. Try again later.";
  }

  if (context === "aiChat" && error.code !== "UNAUTHENTICATED" && error.code !== "ACCOUNT_DISABLED") {
    return aiChatMessage(error);
  }

  const profileCopy = PROFILE_MESSAGES[context];
  if (profileCopy && error.code !== "UNAUTHENTICATED" && error.code !== "FORBIDDEN" && error.code !== "ACCOUNT_DISABLED") {
    return profileCopy[error.code] ?? profileCopy.fallback;
  }

  if (error.code === "VALIDATION_FAILED") {
    if (context === "createAccount" && "role" in error.fieldErrors) {
      return "Each account has exactly one role. Use separate accounts for different roles.";
    }
    return "Some fields need your attention.";
  }

  if (context === "manageServiceLink" && SERVICE_LINK_MESSAGES[error.code]) {
    return SERVICE_LINK_MESSAGES[error.code]!;
  }

  // Administration changes: the server explains protected and one-role refusals itself.
  const explained = error.code === "ROLE_POLICY_VIOLATION" || error.code === "LAST_PERMISSION_HOLDER" || error.code === "PERMISSION_NOT_ALLOWED_FOR_ROLE";
  if (context === "manageAccount" && explained) {
    return error.message && error.message !== error.code ? error.message : "This change is not allowed.";
  }

  if (error.code === "UNAUTHENTICATED" && context === "logout") {
    return "You have been signed out.";
  }

  if (error.status >= 500) {
    return UNAVAILABLE;
  }

  return MESSAGES[error.code] ?? UNAVAILABLE;
}
