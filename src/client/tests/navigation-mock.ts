import { vi } from "vitest";
import { refreshTestLocale } from "./intl";

/**
 * Shared `next/navigation` mock (installed in tests/setup.ts). Tests read `mockRouter.replace`
 * calls and set the current route with `setMockRoute`.
 */
const state = { pathname: "/", search: "" };

export const mockRouter = {
  replace: vi.fn((href: string) => setMockRoute(href)),
  push: vi.fn((href: string) => setMockRoute(href)),
  back: vi.fn(),
  forward: vi.fn(),
  // As the real server does: render again with the language of the cookie.
  refresh: vi.fn(() => refreshTestLocale()),
  prefetch: vi.fn(),
};

export function setMockRoute(href: string): void {
  const url = new URL(href, "http://localhost");
  state.pathname = url.pathname;
  state.search = url.search;
}

export function getMockPathname(): string {
  return state.pathname;
}

export function getMockSearchParams(): URLSearchParams {
  return new URLSearchParams(state.search);
}

export function resetMockNavigation(): void {
  setMockRoute("/");
  mockRouter.replace.mockClear();
  mockRouter.push.mockClear();
}
