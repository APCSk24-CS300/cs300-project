import { NAVIGATION } from "@/libs/navigation";
import type { RoleCode } from "@/libs/roles";

export function dashboardHref(role: RoleCode, id: string): string | undefined {
  const item = NAVIGATION[role].find((entry) => entry.id === id && entry.status === "available");
  return item?.href;
}
