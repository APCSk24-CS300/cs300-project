const FORMAT = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

/** A date and time in Vietnam time for display, or an em dash when there is none. */
export function vnDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "—" : FORMAT.format(new Date(t));
}

/** `3 / 30`, or `3 / unlimited`. */
export function seats(confirmed: number, capacity: number | null | undefined): string {
  return `${confirmed} / ${capacity === null || capacity === undefined ? "unlimited" : capacity}`;
}
