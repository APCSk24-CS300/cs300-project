/** Personal settings: one record per browser (specs/008-user-settings, data-model.md). */

export const STORAGE_KEY = "myhcmus.settings";
export const DARK_QUERY = "(prefers-color-scheme: dark)";

export const OPTIONS = {
  theme: ["light", "dark", "blossom", "mint", "system"],
  textSize: ["small", "default", "large"],
  motion: ["system", "reduce"],
  density: ["comfortable", "compact"],
  weekStart: ["monday", "sunday"],
} as const;

/** The settings chosen from a fixed list of options. */
export type ChoicePreferences = { [K in keyof typeof OPTIONS]: (typeof OPTIONS)[K][number] };

/** `sidebarCollapsed` is a layout choice of this browser, not offered on the Settings page. */
export type Preferences = ChoicePreferences & { sidebarCollapsed: boolean };

export const DEFAULTS: Preferences = {
  theme: "system",
  textSize: "default",
  motion: "system",
  density: "comfortable",
  weekStart: "monday",
  sidebarCollapsed: false,
};

/** Reads the stored text field by field: anything missing or unknown becomes that field's default (FR-015). */
export function parsePreferences(raw: string | null): Preferences {
  let stored: unknown = null;
  try {
    stored = raw === null ? null : JSON.parse(raw);
  } catch {
    stored = null;
  }
  const record = (typeof stored === "object" && stored !== null ? stored : {}) as Record<string, unknown>;
  const result: Record<string, string | boolean> = {};
  for (const [key, allowed] of Object.entries(OPTIONS)) {
    const value = record[key];
    result[key] = (allowed as readonly unknown[]).includes(value) ? (value as string) : DEFAULTS[key as keyof Preferences];
  }
  result.sidebarCollapsed = typeof record.sidebarCollapsed === "boolean" ? record.sidebarCollapsed : DEFAULTS.sidebarCollapsed;
  return result as Preferences;
}
