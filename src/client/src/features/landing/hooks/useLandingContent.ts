import { useMessages } from "next-intl";
import { buildLandingContent } from "@/features/landing/config/content";

export function useLandingContent() {
  return buildLandingContent(useMessages().landing);
}
