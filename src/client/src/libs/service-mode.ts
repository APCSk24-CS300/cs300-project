export type ApiMode = "mock" | "real";
export type DataSource = "mock" | "api";

/**
 * Production always uses the backend. Local development can select a source
 * with `NEXT_PUBLIC_API_MODE` or the legacy `NEXT_PUBLIC_DATA_SOURCE`.
 */
export function getApiMode(): ApiMode {
  if (process.env.NODE_ENV === "production") return "real";
  const mode = process.env.NEXT_PUBLIC_API_MODE;
  if (mode === "real" || mode === "mock") {
    return mode;
  }
  return process.env.NEXT_PUBLIC_DATA_SOURCE === "api" ? "real" : "mock";
}

export function getDataSource(): DataSource {
  return getApiMode() === "real" ? "api" : "mock";
}

export function isMockDataSource(): boolean {
  return getApiMode() === "mock";
}
