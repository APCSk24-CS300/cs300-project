import { NextIntlClientProvider } from "next-intl";
import { useEffect, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { LOCALE_COOKIE, TIME_ZONE, parseLocale, type Locale } from "@/i18n/config";
import { messagesFor } from "@/i18n/messages";

/**
 * Stands in for the server's locale handling: English unless the `locale` cookie says otherwise, read
 * again on `router.refresh()`. A missing or broken message fails the test (specs/009-i18n, FR-012).
 */
const listeners = new Set<() => void>();

export function refreshTestLocale(): void {
  for (const listener of listeners) listener();
}

function readLocale(): Locale {
  if (typeof document === "undefined") return "en";

  const cookieLocale = document.cookie.match(
    new RegExp(`(?:^|; )${LOCALE_COOKIE}=([^;]*)`),
  )?.[1];

  return parseLocale(cookieLocale ?? "en");
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function fail(error: Error): never {
  throw error;
}

export function TestIntlProvider({ children }: { children?: ReactNode }) {
  const locale = useSyncExternalStore(subscribe, readLocale, readLocale);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return (
    <NextIntlClientProvider locale={locale} messages={messagesFor(locale)} timeZone={TIME_ZONE} onError={fail}>
      {children}
    </NextIntlClientProvider>
  );
}

/** Adds the provider outside whatever wrapper a test passes to `render` or `renderHook`. */
export function withIntl<T extends { wrapper?: ComponentType<{ children: ReactNode }> } | undefined>(options: T) {
  const Inner = options?.wrapper;
  const wrapper = Inner
    ? function IntlAround({ children }: { children: ReactNode }) {
        return (
          <TestIntlProvider>
            <Inner>{children}</Inner>
          </TestIntlProvider>
        );
      }
    : TestIntlProvider;
  return { ...(options ?? {}), wrapper };
}

