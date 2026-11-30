import { CHAT_LIMITS } from "@/features/assistant/types/assistant";

/** Text of the AI Student Assistant (UC-06), kept in one place so it can be translated later (UC-08). */
export const ASSISTANT_CONTENT = {
  title: "AI Student Assistant",
  description: "Ask about student activities, training points, registrations and university procedures.",
  newChatLabel: "New chat",
  logLabel: "Conversation with the AI Student Assistant",
  emptyTitle: "How can I help you today?",
  emptyDescription: "Ask a question below, or start with one of these:",
  suggestions: [
    "How do I earn training points?",
    "Which activities can I still register for?",
    "How do I appeal my training score?",
  ],
  inputLabel: "Your question",
  inputPlaceholder: "Ask about activities, training points or procedures…",
  inputHint: `Press Enter to send, Shift + Enter for a new line. Up to ${CHAT_LIMITS.maxMessageLength.toLocaleString("en-US")} characters.`,
  sendLabel: "Send",
  sendingLabel: "Sending",
  typingLabel: "The assistant is writing an answer",
  youLabel: "You",
  assistantLabel: "Assistant",
  blockedLabel: "Outside what I can help with",
  notSentLabel: "Not sent",
  errorTitle: "Your question wasn't answered",
  retryLabel: "Try again",
  /** Design 7.1: the line under the input box. */
  privacyNotice: "Chats are not saved, except messages flagged for misuse. Don't share personal information.",
  accuracyNotice: "Answers may be incomplete. Confirm important details with the Student Affairs Office.",
} as const;
