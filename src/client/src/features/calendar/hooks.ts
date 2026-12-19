"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { isDayKey } from "./lib/dates";
import { EVENT_STATUSES, type EventStatus } from "./lib/event-status";

export type CalendarView = "month" | "week" | "agenda";
const VIEWS: readonly CalendarView[] = ["month", "week", "agenda"];

export interface CalendarUrlState {
  view: CalendarView;
  /** The selected day, or null for "today". */
  date: string | null;
  show: ReadonlySet<EventStatus>;
}

/**
 * The view, the selected day and the filters live in the address (`?view=month&date=2026-12-12&show=registered,open`),
 * so a link or a refresh gives the same screen. A missing or broken value falls back to its default.
 */
export function useCalendarUrlState(): CalendarUrlState & { update: (patch: Partial<{ view: CalendarView; date: string | null; show: ReadonlySet<EventStatus> }>) => void } {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const rawView = params.get("view");
  const rawDate = params.get("date");
  const rawShow = params.get("show");

  const state = useMemo<CalendarUrlState>(() => {
    const view = (VIEWS as readonly string[]).includes(rawView ?? "") ? (rawView as CalendarView) : "month";
    const date = isDayKey(rawDate) ? rawDate : null;
    const listed = rawShow === null ? null : rawShow.split(",").filter((s): s is EventStatus => (EVENT_STATUSES as string[]).includes(s));
    return { view, date, show: new Set(listed ?? EVENT_STATUSES) };
  }, [rawView, rawDate, rawShow]);

  const update = useCallback(
    (patch: Partial<{ view: CalendarView; date: string | null; show: ReadonlySet<EventStatus> }>) => {
      const next = new URLSearchParams(params.toString());
      if (patch.view === "month") next.delete("view");
      else if (patch.view !== undefined) next.set("view", patch.view);
      if (patch.date === null) next.delete("date");
      else if (patch.date !== undefined) next.set("date", patch.date);
      if (patch.show !== undefined) {
        const everything = EVENT_STATUSES.every((status) => patch.show!.has(status));
        if (everything) next.delete("show");
        else next.set("show", EVENT_STATUSES.filter((status) => patch.show!.has(status)).join(","));
      }
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  return { ...state, update };
}

/** `true` while the media query matches; before the browser answers (server, tests) it is `fallback`. */
export function useMediaQuery(query: string, fallback: boolean): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    [query],
  );
  const get = () => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query).matches : fallback);
  return useSyncExternalStore(subscribe, get, () => fallback);
}
