import { msg } from "@/i18n/message";
import { isApiError, type ApiErrorCode } from "@/libs/api-client";

/**
 * The ONLY place where error codes become user-facing copy (spec FR-011). The copy is returned as a message
 * reference (render it with `useMessage`); an explanation written by the server is passed through as it is.
 */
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

const UNAVAILABLE = msg("errors.unavailable");

/** Service-link administration copy (spec 004 US3 #4, #5). */
const SERVICE_LINK_MESSAGES: Partial<Record<ApiErrorCode, string>> = {
  DUPLICATE_VALUE: msg("errors.duplicateService"),
  PRECONDITION_FAILED: msg("errors.staleLink"),
  NOT_FOUND: msg("errors.missingLink"),
};

/** UC-03 copy (plan 006 §5). The BE answers 409 for both a taken phone number and an avatar race. */
const PROFILE_MESSAGES: Partial<Record<ErrorContext, Partial<Record<ApiErrorCode, string>> & { fallback: string }>> = {
  profilePhone: {
    DUPLICATE_VALUE: msg("errors.duplicatePhone"),
    fallback: msg("errors.phoneSaveFailed"),
  },
  avatarUpload: {
    UNSUPPORTED_FILE: msg("errors.avatarUnsupported"),
    DUPLICATE_VALUE: msg("errors.avatarRaceSave"),
    fallback: msg("errors.avatarSaveFailed"),
  },
  avatarRemove: {
    DUPLICATE_VALUE: msg("errors.avatarRaceRemove"),
    fallback: msg("errors.avatarRemoveFailed"),
  },
};

/** `payload.data.reason` of a refused chat request, if the BE sent one. */
function rejectionReason(body: Record<string, unknown> | undefined): string | null {
  const payload = body?.payload;
  const data = payload && typeof payload === "object" ? (payload as Record<string, unknown>).data : null;
  const reason = data && typeof data === "object" ? (data as Record<string, unknown>).reason : null;
  return typeof reason === "string" ? reason : null;
}

/** UC-06 copy. The BE sends 429 (rate limit, `Retry-After`) and 503 (AI down or out of quota). */
function aiChatMessage(error: { status: number; code: ApiErrorCode; retryAfterSeconds?: number; body?: Record<string, unknown> }): string {
  if (error.status === 429) {
    const seconds = error.retryAfterSeconds;
    return seconds !== undefined && Number.isFinite(seconds) && seconds > 0
      ? msg("errors.aiRateSeconds", { seconds: Math.ceil(seconds) })
      : msg("errors.aiRate");
  }
  if (error.code === "FORBIDDEN") return msg("errors.aiForbidden");
  if (error.code === "VALIDATION_FAILED") {
    // The BE says why (`payload.data.reason`): only a too-long text asks the student to shorten it.
    const reason = rejectionReason(error.body);
    if (reason === "too_long") return msg("errors.aiTooLong");
    if (reason === "stale_history") return msg("errors.aiStaleHistory");
    return msg("errors.aiInvalid");
  }
  return msg("errors.aiUnavailable");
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
  INVALID_CREDENTIALS: msg("errors.invalidCredentials"),
  ACCOUNT_DISABLED: msg("errors.accountDisabled"),
  ROLE_MISSING: msg("errors.roleMissing"),
  UNAUTHENTICATED: msg("errors.sessionExpired"),
  FORBIDDEN: msg("errors.forbidden"),
  NOT_FOUND: msg("errors.notFound"),
  CURRENT_PASSWORD_INCORRECT: msg("errors.currentPassword"),
  DUPLICATE_VALUE: msg("errors.duplicate"),
  ROLE_POLICY_VIOLATION:
    msg("errors.rolePolicy"),
  PASSWORD_CHANGE_REQUIRED: msg("errors.passwordChangeRequired"),
  PRECONDITION_FAILED: msg("errors.preconditionFailed"),
  POLICY_VERSION_IMMUTABLE: msg("errors.versionImmutable"),
  UNSUPPORTED_FILE: msg("errors.unsupportedFile"),
  IMPORT_EXPIRED: msg("errors.importExpired"),
  SELF_PROTECTION: msg("errors.selfProtection"),
  LAST_ADMINISTRATOR: msg("errors.lastAdministrator"),
  PERMISSION_NOT_ALLOWED_FOR_ROLE: msg("errors.permissionNotAllowed"),
  ADMINISTRATORS_MANAGE_REQUIRED: msg("errors.administratorsManage"),
  LAST_PERMISSION_HOLDER: msg("errors.lastPermissionHolder"),
  CATEGORY_IN_USE: msg("errors.categoryInUse"),
  IN_USE: msg("errors.referenceInUse"),
  DUPLICATE_MAPPING: msg("errors.duplicateMapping"),
  NEXT_YEAR_MISSING: msg("errors.nextYearMissing"),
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
      ? msg("errors.lockedAt", { time })
      : msg("errors.locked");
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
      return msg("errors.oneRole");
    }
    return msg("errors.fieldsNeedAttention");
  }

  if (context === "manageServiceLink" && SERVICE_LINK_MESSAGES[error.code]) {
    return SERVICE_LINK_MESSAGES[error.code]!;
  }

  // Administration changes: the server explains protected and one-role refusals itself.
  const explained = error.code === "ROLE_POLICY_VIOLATION" || error.code === "LAST_PERMISSION_HOLDER" || error.code === "PERMISSION_NOT_ALLOWED_FOR_ROLE";
  if (context === "manageAccount" && explained) {
    return error.message && error.message !== error.code ? error.message : msg("errors.changeNotAllowed");
  }

  if (error.code === "UNAUTHENTICATED" && context === "logout") {
    return msg("errors.signedOut");
  }

  if (error.status >= 500) {
    return UNAVAILABLE;
  }

  return MESSAGES[error.code] ?? UNAVAILABLE;
}
