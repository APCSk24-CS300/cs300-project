/**
 * Saves a downloaded file (a report export, an import template) in the browser (spec 007, UC-20 A6, UC-18 A11). The request itself
 * goes through the shared API client with `responseType: "blob"`, so the base URL, bearer token and error mapping are the same as
 * every other call; this helper only reads the file name from `Content-Disposition` and triggers the save.
 */

/** The file name of an attachment header, or the fallback. Handles `filename="x.csv"`, `filename=x.csv` and `filename*=UTF-8''x.csv`. */
export function fileNameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (encoded) {
    try {
      return sanitize(decodeURIComponent(encoded[1]!.trim()), fallback);
    } catch {
      return fallback;
    }
  }
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(header);
  return sanitize((plain?.[1] ?? plain?.[2] ?? "").trim(), fallback);
}

/** A bare file name: no folders and no characters a file system refuses. */
function sanitize(name: string, fallback: string): string {
  const base = name.split(/[\/]/).pop() ?? "";
  const clean = base.replace(/[<>:"|?*\u0000-\u001f]/g, "_").trim();
  return clean === "" || clean === "." || clean === ".." ? fallback : clean;
}

/** Offers the blob to the user as a download. Returns the file name used. */
export function saveDownloadedFile(file: { data: Blob; headers: Headers }, fallbackName: string): string {
  const name = fileNameFromDisposition(file.headers.get("Content-Disposition"), fallbackName);
  const url = URL.createObjectURL(file.data);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    // revoked on the next turn so the browser has started the save
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return name;
}
