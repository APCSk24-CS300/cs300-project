import type { PublishedCriterion } from "./types";
import type { Locale } from "@/i18n/config";
import type { CriterionOption } from "../participation-shared/CriterionSelect";

// Group by the admitted handbook identity. The endpoint accepts the resulting IDs as one CSV filter.
export function discoveryCriteria(rows: PublishedCriterion[], locale: Locale): CriterionOption[] {
 const groups = new Map<string, PublishedCriterion[]>();
 for (const row of rows) {
  const key = row.sectionCode && row.categoryCode
   ? JSON.stringify([row.categoryCode,row.sectionCode]) : row.value;
  const group = groups.get(key) ?? [];
  group.push(row);
  groups.set(key,group);
 }
 return Array.from(groups.values(), group => {
  const row = group[0]!;
  const section = locale === "vi" ? row.sectionVi : row.sectionEn;
  const category = locale === "vi" ? row.categoryVi : row.categoryEn;
  return {
   value: [...new Set(group.map(item=>item.value))].sort().join(","),
   label: [row.sectionCode,section || row.label].filter(Boolean).join(" "),
   path: row.categoryCode ? [{key:row.categoryCode,label:[row.categoryCode,category].filter(Boolean).join(" ")}] : [],
  };
 }).sort((a,b)=>a.label.localeCompare(b.label,locale,{numeric:true}));
}
