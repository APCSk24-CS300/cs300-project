/** Localize only known semester names; never infer a semester from its database ID. */
export function semesterLabel(name: string, locale: "vi" | "en", academicYear?: string): string {
  const text = name.trim();
  const named = /^(?:Semester|Học kỳ)\s+([123])(?:\s*[,/·-]\s*(\d{4})[-–](\d{4}))?$/iu.exec(text);
  const code = /^([123])(\d{4})$/.exec(text);
  const number = named?.[1] ?? code?.[1];
  if (!number) return name;
  const year = named?.[2] && named[3] ? `${named[2]}-${named[3]}` : code ? `${code[2]}-${Number(code[2])+1}` : academicYear;
  return `${locale === "vi" ? "Học kỳ" : "Semester"} ${number}${year ? "/" + year : ""}`;
}
