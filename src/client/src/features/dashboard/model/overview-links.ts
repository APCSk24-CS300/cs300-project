import { NAVIGATION, flattenNav } from "@/libs/navigation";
import type { RoleCode } from "@/libs/roles";

export function dashboardHref(role: RoleCode, id: string): string | undefined {
  const items = NAVIGATION[role];
  const destination = role === "manager" && id === "reports" ? "activity-reports" : id;
  const item = [...items,...flattenNav(items)].find((entry) => entry.id === destination && entry.status === "available");
  return item?.href;
}
