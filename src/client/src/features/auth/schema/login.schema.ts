import { z } from "zod";
import { msg } from "@/i18n/message";

/** Sign-in input (FR-001, FR-002). No role field: the role comes from the account. */
export const LoginSchema = z.object({
  email: z.string().trim().min(1, msg("validation.emailRequired")).pipe(z.email(msg("validation.emailInvalid"))),
  password: z.string().min(1, msg("validation.passwordRequired")),
});

export type LoginSchemaType = z.infer<typeof LoginSchema>;
