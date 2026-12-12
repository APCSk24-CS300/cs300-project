import en from "@/messages/en.json";
/** Text of the AI Student Assistant (UC-06), kept in one place so it can be translated later (UC-08). */
/** The English copy; components read the localized catalogue with the same shape (specs/009-i18n). */
export const ASSISTANT_CONTENT = {
  ...en.assistant.content,
  suggestions: Object.values(en.assistant.content.suggestions),
  overlapLabel: (title: string) => `Overlaps with "${title}"`,
  proposalConfirmLabel: (n: number) => (n === 1 ? "Register for 1 activity" : `Register for ${n} activities`),
  proposalFollowUp: (n: number) => `I confirmed ${n === 1 ? "1 registration" : `${n} registrations`}.`,
};
