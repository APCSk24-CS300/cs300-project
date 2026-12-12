import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import "./globals.css";
import { Provider } from "@/providers/provider";
import { PreferencesSync } from "@/features/settings/components/PreferencesSync";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "vietnamese"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "vietnamese"],
});

/** Pages without their own title still need one. */
export const metadata: Metadata = { title: "myHCMUS" };

interface RootLayoutProps {
  children: React.ReactNode;
}

export default async function RootLayout({ children }: RootLayoutProps) {
  const locale = await getLocale();
  return (
    // The head script sets attributes from this browser's settings before React hydrates.
    <html lang={locale} suppressHydrationWarning>
      <head>
        {/* Blocking on purpose: it must run before the first paint (specs/008-user-settings, D-025). */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/settings-boot.js" />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} font-sans`}>
        <NextIntlClientProvider>
          <PreferencesSync />
          <Provider>{children}</Provider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
