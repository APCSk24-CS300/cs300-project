import { getMessages } from "next-intl/server";
import type { Metadata } from "next";
import { LandingPage } from "@/features/landing";
import { buildLandingMetadata } from "@/features/landing/metadata";

export async function generateMetadata(): Promise<Metadata> {
  return buildLandingMetadata((await getMessages()).landing);
}

export default function PublicHomePage() {
  return <LandingPage />;
}
