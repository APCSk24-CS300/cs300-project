"use client";

import { useState } from "react";
import { adminConfigService } from "@/features/admin-config/services/admin-config.service";
import type { Category, Criterion } from "@/features/admin-config/types/admin-config";
import { useAsyncResource } from "@/hooks/useAsyncResource";

/** Categories for System Configuration (UC-30 step 2). `refresh` reloads after a change or a conflict. */
export function useCategories() {
  const [includeInactive, setIncludeInactive] = useState(false);
  const resource = useAsyncResource<Category[]>(() => adminConfigService.listCategories(includeInactive), [includeInactive]);
  return { ...resource, includeInactive, setIncludeInactive };
}

/**
 * Criteria with their scoring policy versions (UC-30 step 2). While a reload runs, the last loaded criteria stay on screen
 * (`data`), so open forms and notices are not lost when a change triggers `retry`.
 */
export function useCriteria() {
  const [includeInactive, setIncludeInactive] = useState(false);
  const resource = useAsyncResource<Criterion[]>(() => adminConfigService.listCriteria(includeInactive), [includeInactive]);
  const [last, setLast] = useState<Criterion[] | null>(null);
  if (resource.status === "success" && resource.data && resource.data !== last) setLast(resource.data);
  return { ...resource, data: resource.data ?? last, includeInactive, setIncludeInactive };
}
