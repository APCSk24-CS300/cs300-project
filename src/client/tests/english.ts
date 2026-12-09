import { createTranslator } from "next-intl";
import { translateMessage, type MessageKey, type MessageValues, type Translate } from "@/i18n/message";
import { messagesFor } from "@/i18n/messages";

const translator = createTranslator({
  locale: "en",
  messages: messagesFor("en"),
  onError(error) {
    throw error;
  },
});

/** The English translator, for unit tests of code that returns message references or keys. */
export const tEnglish: Translate = (key: MessageKey, values?: MessageValues) => translator(key, values);

/** The English text of a message reference; other values come back unchanged. */
export function english<T>(value: T): T {
  return translateMessage(tEnglish, value);
}
