import { vi } from "vitest";
import { DARK_QUERY } from "./preferences";

/** A controllable operating-system theme for tests. */
export function setSystemTheme(initial: "light" | "dark") {
  let dark = initial === "dark";
  const handlers = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query === DARK_QUERY && dark;
    },
    media: query,
    addEventListener: (_: string, handler: () => void) => handlers.add(handler),
    removeEventListener: (_: string, handler: () => void) => handlers.delete(handler),
  }));
  return {
    change(next: "light" | "dark") {
      dark = next === "dark";
      for (const handler of [...handlers]) handler();
    },
  };
}
