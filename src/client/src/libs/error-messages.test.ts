import { describe, expect, it } from "vitest";
import { ApiError, type ApiErrorCode } from "@/libs/api-client";
import { toUserMessage, type ErrorContext } from "@/libs/error-messages";
import { english } from "../../tests/english";

const err = (code: ApiErrorCode, status = 400, extra: Partial<ApiError> = {}) =>
  new ApiError({ status, code, ...extra });

const say = (error: unknown, context: ErrorContext) => english(toUserMessage(error, context));

describe("toUserMessage", () => {
  it("uses the same text for unknown email and wrong password", () => {
    expect(say(err("INVALID_CREDENTIALS", 401), "login")).toBe(
      "Email or password is incorrect.",
    );
  });

  it("maps every sign-in failure to non-technical copy", () => {
    expect(say(err("ACCOUNT_DISABLED", 403), "login")).toBe(
      "This account is disabled. Contact the administrator.",
    );
    expect(say(err("ROLE_MISSING", 403), "login")).toBe(
      "This account cannot be signed in. Contact the administrator.",
    );
    expect(say(err("NETWORK_ERROR", 0), "login")).toBe(
      "The service is unavailable. Please try again.",
    );
    expect(say(err("SERVICE_UNAVAILABLE", 503), "login")).toBe(
      "The service is unavailable. Please try again.",
    );
  });

  it("includes the retry time for a locked account", () => {
    const message = say(
      new ApiError({ status: 423, code: "ACCOUNT_LOCKED", retryAfterSeconds: 600 }),
      "login",
    );
    expect(message).toMatch(/^Too many failed attempts\. Try again after \d{2}:\d{2}\.$/);
  });

  it("explains the one-role rule for a rejected role on account creation", () => {
    const error = new ApiError({
      status: 400,
      code: "VALIDATION_FAILED",
      fieldErrors: { role: "Must be one value" },
    });
    expect(say(error, "createAccount")).toContain("exactly one role");
  });

  it("never leaks status numbers or server text", () => {
    const codes: ApiErrorCode[] = ["UNKNOWN", "FORBIDDEN", "DUPLICATE_VALUE", "CURRENT_PASSWORD_INCORRECT"];
    for (const code of codes) {
      const text = say(new ApiError({ status: 500, code, message: "stack trace at x.ts:1" }), "load");
      expect(text).not.toMatch(/\d{3}|stack|x\.ts/);
    }
    expect(say(new Error("raw"), "load")).toBe("The service is unavailable. Please try again.");
  });
  it("service-link administration copy (manageServiceLink)", () => {
    const e = (status: number, code: ApiErrorCode) => new ApiError({ status, code });
    expect(say(e(409, "DUPLICATE_VALUE"), "manageServiceLink")).toBe("A service with this name already exists.");
    expect(say(e(412, "PRECONDITION_FAILED"), "manageServiceLink")).toBe(
      "This link was changed by someone else. Reload to see the latest version, then try again.",
    );
    expect(say(e(404, "NOT_FOUND"), "manageServiceLink")).toBe("This link no longer exists. Reload to see the current list.");
    expect(say(e(400, "VALIDATION_FAILED"), "manageServiceLink")).toBe("Some fields need your attention.");
    expect(say(e(503, "SERVICE_UNAVAILABLE"), "hub")).toBe("The service is unavailable. Please try again.");
    expect(say(e(403, "FORBIDDEN"), "hub")).toBe("You don't have permission to do this.");
  });

  it("UC-03 copy: phone, avatar upload and removal (plan 006 step 5)", () => {
    const e = (status: number, code: ApiErrorCode) => new ApiError({ status, code });
    expect(say(e(409, "DUPLICATE_VALUE"), "profilePhone")).toBe("This phone number is already used by another account.");
    expect(say(e(503, "SERVICE_UNAVAILABLE"), "profilePhone")).toBe("Your phone number could not be saved. Please try again.");
    expect(say(e(400, "UNSUPPORTED_FILE"), "avatarUpload")).toBe("Choose a JPG or PNG image up to 10 MB. Your saved picture is unchanged.");
    expect(say(e(409, "DUPLICATE_VALUE"), "avatarUpload")).toContain("unchanged");
    expect(say(e(500, "UNKNOWN"), "avatarUpload")).toBe("Picture could not be saved. Your saved picture is unchanged. Please retry.");
    expect(say(e(500, "UNKNOWN"), "avatarRemove")).toBe("Picture could not be removed. Please retry.");
    expect(say(new Error("x"), "avatarRemove")).toBe("The service is unavailable. Please try again.");
    // Session-level codes keep their own copy in every context.
    expect(say(e(401, "UNAUTHENTICATED"), "avatarUpload")).toBe("Your session has expired. Please sign in again.");
  });
});
