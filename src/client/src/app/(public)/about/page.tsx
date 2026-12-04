import type { Metadata } from "next";
import { AboutPage } from "@/features/about/components/AboutPage";
import { ABOUT_CONTENT } from "@/features/about/config/content";

export const metadata: Metadata = { title: "About Us | myHCMUS", description: ABOUT_CONTENT.lead };

export default function PublicAboutPage() {
  return <AboutPage />;
}
