import { z } from "zod";
import { ROLE_CODES } from "@/libs/roles";
import { TEMP_PASSWORD_MIN_LENGTH } from "@/features/admin-users/lib/temporary-password";
import { msg } from "@/i18n/message";
import { isValidPhoneNumber } from "@/libs/validation/phone";

/**
 * data-model §2.6. Phone: the shared rule (libs/validation/phone.ts, plan 006 Q4). The contract defines
 * the pattern only for UpdateProfileRequest; for CreateUserRequest it is FE + mock only (DOC-07).
 * `AccountFieldsSchema` validates the form step; `NewAccountSchema` the full draft incl. the
 * temporary password (review step).
 */
const fields = {
  email: z.string().trim().toLowerCase().min(1, msg("validation.emailRequired")).pipe(z.email(msg("validation.emailInvalid"))),
  fullName: z.string().trim().min(1, msg("validation.fullNameRequired")).max(100, msg("validation.maxChars", { count: 100 })),
  role: z.enum(ROLE_CODES, msg("validation.oneRole")),
  phoneNumber: z.string().trim().refine(isValidPhoneNumber, msg("validation.phone")),
  studentNumber: z.string().trim(),
  facultyId: z.string(),
};

type StudentFields = { role: string; studentNumber: string; facultyId: string };

function studentRule(value: StudentFields, ctx: z.RefinementCtx) {
  if (value.role !== "student") {
    return;
  }
  if (!value.studentNumber) {
    ctx.addIssue({ code: "custom", path: ["studentNumber"], message: msg("validation.studentNumberRequired") });
  } else if (value.studentNumber.length > 20) {
    ctx.addIssue({ code: "custom", path: ["studentNumber"], message: msg("validation.maxChars", { count: 20 }) });
  }
  if (!value.facultyId) {
    ctx.addIssue({ code: "custom", path: ["facultyId"], message: msg("validation.facultyRequired") });
  }
}

export const AccountFieldsSchema = z.object(fields).superRefine(studentRule);

export const TemporaryPasswordSchema = z.string().min(TEMP_PASSWORD_MIN_LENGTH, msg("validation.passwordShort", { count: TEMP_PASSWORD_MIN_LENGTH }));

export const NewAccountSchema = z
  .object({ ...fields, temporaryPassword: TemporaryPasswordSchema, passwordOverridden: z.boolean() })
  .superRefine(studentRule);

export type AccountFieldsInput = z.input<typeof AccountFieldsSchema>;
export type AccountFields = z.output<typeof AccountFieldsSchema>;
