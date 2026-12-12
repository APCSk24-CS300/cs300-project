import en from "@/messages/en.json";
import vi from "@/messages/vi.json";
import type { RequestStatus } from "./requests-api";

export const requestMessages = {
  en: en.requests,
  vi: vi.requests,
};

export type RequestsLocale = keyof typeof requestMessages;
export const requestStatus: Record<RequestsLocale, Record<RequestStatus, string>> = {
  en: en.requestStatus,
  vi: vi.requestStatus,
};
