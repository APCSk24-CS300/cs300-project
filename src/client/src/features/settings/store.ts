import { DARK_QUERY, DEFAULTS, STORAGE_KEY, parsePreferences, type Preferences } from "./preferences";

/**
 * The only module that reads or writes the settings record. When the browser refuses to store it,
 * choices are held in memory for the visit (FR-016).
 */

let unsaved: Preferences | null = null;
let writeFailed = false;
let cachedRaw: string | null = null;
let cached: Preferences = DEFAULTS;
const listeners = new Set<() => void>();

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getPreferences(): Preferences {
  if (unsaved) return unsaved;
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parsePreferences(raw);
  }
  return cached;
}

let probed: boolean | null = null;

/** False when choices will not be remembered after this visit. */
export function isStorageWorking(): boolean {
  if (writeFailed) return false;
  if (probed === null) {
    try {
      const probe = `${STORAGE_KEY}.probe`;
      window.localStorage.setItem(probe, "1");
      window.localStorage.removeItem(probe);
      probed = true;
    } catch {
      probed = false;
    }
  }
  return probed;
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches;
}

function setAttribute(root: HTMLElement, name: string, value: string | null) {
  if (value === null) root.removeAttribute(name);
  else root.setAttribute(name, value);
}

/** Reflects the settings on `<html>`; the style sheet does the rest (contracts/preferences.md). */
export function applyPreferences(preferences: Preferences = getPreferences()): void {
  const root = document.documentElement;
  const { theme, textSize, motion, density } = preferences;
  setAttribute(root, "data-theme", theme === "system" ? (systemPrefersDark() ? "dark" : "light") : theme);
  setAttribute(root, "data-text-size", textSize === "default" ? null : textSize);
  setAttribute(root, "data-motion", motion === "reduce" ? "reduce" : null);
  setAttribute(root, "data-density", density === "compact" ? "compact" : null);
}

function changed() {
  applyPreferences();
  for (const listener of listeners) listener();
}

export function updatePreferences(patch: Partial<Preferences>): void {
  const next = { ...getPreferences(), ...patch };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    unsaved = null;
    writeFailed = false;
    probed = true;
  } catch {
    unsaved = next;
    writeFailed = true;
  }
  changed();
}

/** Removes the settings record and nothing else (FR-020, D-019). */
export function resetPreferences(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    unsaved = null;
    writeFailed = false;
    probed = null;
  } catch {
    unsaved = { ...DEFAULTS };
    writeFailed = true;
  }
  changed();
}

/** Follows changes made here, in other tabs (FR-017) and by the operating system theme (FR-005). */
export function subscribePreferences(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  listeners.add(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== STORAGE_KEY) return;
    unsaved = null;
    applyPreferences();
    listener();
  };
  const onSystemTheme = () => {
    applyPreferences();
    listener();
  };
  const media = typeof window.matchMedia === "function" ? window.matchMedia(DARK_QUERY) : null;
  window.addEventListener("storage", onStorage);
  media?.addEventListener?.("change", onSystemTheme);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
    media?.removeEventListener?.("change", onSystemTheme);
  };
}
