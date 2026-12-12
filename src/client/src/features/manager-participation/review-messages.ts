import en from "@/messages/en.json";
import vi from "@/messages/vi.json";
export const reviewMessages = {
  en: { ...en.participationReview, confirmAll: (count: number) => en.participationReview.confirmAll.replace("{count}", String(count)) },
  vi: { ...vi.participationReview, confirmAll: (count: number) => vi.participationReview.confirmAll.replace("{count}", String(count)) },
};
