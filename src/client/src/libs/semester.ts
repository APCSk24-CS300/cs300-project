/** Convert a calendar month or compact quarter code into the display form `Q1/2026`. */
export function formatQuarterName(value: string): string {
  const name = value.trim();
  const quarter = /^Q([1-4])\s*\/?\s*((?:19|20)\d{2})$/i.exec(name);
  if (quarter) return `Q${quarter[1]}/${quarter[2]}`;

  const monthCode = /^(?:(?:Semester|Month)\s+)?(\d{1,2})\s*(?:\/|,\s*)?\s*((?:19|20)\d{2})(?:-\d{4})?$/i.exec(name);
  if (monthCode) {
    const month = Number(monthCode[1]);
    if (month >= 1 && month <= 12) return `Q${Math.ceil(month / 3)}/${monthCode[2]}`;
  }

  const compactCode = /^(\d{1,2})((?:19|20)\d{2})$/.exec(name);
  if (compactCode) {
    const month = Number(compactCode[1]);
    if (month >= 1 && month <= 12) return `Q${Math.ceil(month / 3)}/${compactCode[2]}`;
  }

  return name;
}
