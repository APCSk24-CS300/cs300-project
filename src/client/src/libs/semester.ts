/** Format database semester codes such as `1/2026` (and legacy `12026`). */
export function formatSemesterName(value: string): string {
  const name = value.trim();
  const match = /^(?:Semester\s+)?([123])\s*(?:\/|,\s*)?\s*((?:19|20)\d{2})(?:-\d{4})?$/i.exec(name);
  return match ? `Semester ${match[1]} / ${match[2]}` : name;
}
