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

const ORGANIZATION_TYPE_LABEL: Record<string, string> = { club: "club", faculty: "faculty", department: "department", student_affairs_office: "office" };

/** An organization in the owning-organization select: its name and what kind of unit it is, so a faculty and a club of the same name differ. */
export function organizationOptionLabel(o: { name: string; type: string }): string {
  return `${o.name} (${ORGANIZATION_TYPE_LABEL[o.type] ?? o.type})`;
}
