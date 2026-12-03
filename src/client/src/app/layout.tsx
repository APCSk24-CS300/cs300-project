import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Provider } from "@/providers/provider";
import { PreferencesSync } from "@/features/settings/components/PreferencesSync";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/** Pages without their own title still need one. */
export const metadata: Metadata = { title: "myHCMUS" };

interface RootLayoutProps {
  children: React.ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    // The head script sets attributes from this browser's settings before React hydrates.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Blocking on purpose: it must run before the first paint (specs/008-user-settings, D-025). */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/settings-boot.js" />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} font-sans`}>
        <PreferencesSync />
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
