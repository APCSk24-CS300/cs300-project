"use client";

import { useEffect, useState } from "react";
import { prefersReducedMotion } from "@/hooks/useReducedMotion";
import type { SectionId } from "@/types/navigation";

function getHeaderOffset(): number {
  if (typeof window === "undefined") {
    return 72;
  }

  const value = getComputedStyle(document.documentElement)
    .getPropertyValue("--header-height")
    .trim();
  const parsed = Number.parseFloat(value);
  const headerHeight = Number.isFinite(parsed) ? parsed : 56;

  return headerHeight + 16;
}

type ScrollOptions = {
  updateHash?: boolean;
  focus?: boolean;
};

export function scrollToSection(
  id: SectionId | string,
  { updateHash = true, focus = false }: ScrollOptions = {},
): void {
  if (typeof document === "undefined") {
    return;
  }

  const element = document.getElementById(id);

  if (!element) {
    return;
  }

  if (updateHash) {
    window.history.pushState(null, "", `#${id}`);
  }

  const top =
    element.getBoundingClientRect().top + window.scrollY - getHeaderOffset();

  window.dispatchEvent(new CustomEvent(SECTION_NAVIGATE_EVENT, { detail: id }));
  window.scrollTo({
    top: Math.max(0, top),
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });

  if (focus) {
    element.focus({ preventScroll: true });
  }
}

export function scrollToHash(hash: string): void {
  const id = hash.replace(/^#/, "");

  if (id.length === 0) {
    return;
  }

  scrollToSection(id, { updateHash: false });
}

export function useHashScroll(): void {
  useEffect(() => {
    const restore = () => {
      if (window.location.hash) {
        window.requestAnimationFrame(() => scrollToHash(window.location.hash));
      }
    };

    restore();
    window.addEventListener("hashchange", restore);
    window.addEventListener("popstate", restore);

    return () => {
      window.removeEventListener("hashchange", restore);
      window.removeEventListener("popstate", restore);
    };
  }, []);
}

/** Fired by scrollToSection so the scroll spy can highlight the section that was asked for. */
export const SECTION_NAVIGATE_EVENT = "myhcmus:section-navigate";

/** How far below the header a section's top may sit and still count as the current one. */
const ACTIVATION_TOLERANCE = 8;
/** Keys that scroll the page; other keys (Tab, typing) leave a nav click's highlight alone. */
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
/** Quiet time after the last scroll event before a programmatic scroll counts as finished. */
const SCROLL_SETTLE_MS = 150;

/**
 * The current section is the last one whose top has reached the line just below the fixed
 * header. At the very bottom of the page the last section wins, since it may be too short to
 * ever reach that line.
 */
export function getActiveSection(ids: readonly SectionId[]): SectionId | null {
  const present = ids.filter((id) => document.getElementById(id) !== null);

  if (present.length === 0) {
    return null;
  }

  const root = document.documentElement;

  if (root.scrollHeight > window.innerHeight && window.innerHeight + window.scrollY >= root.scrollHeight - 2) {
    return present[present.length - 1];
  }

  const line = getHeaderOffset() + ACTIVATION_TOLERANCE;
  let active = present[0];

  for (const id of present) {
    const element = document.getElementById(id);

    if (element && element.getBoundingClientRect().top <= line) {
      active = id;
    }
  }

  return active;
}

/**
 * Tracks which section is under the header (issue #164). A nav click highlights its target
 * right away and keeps it until that scroll settles, so neighbours passed on the way, or a
 * short last section the page cannot scroll to, never steal the highlight.
 */
export function useScrollSpy(ids: SectionId[]): SectionId | null {
  const [activeId, setActiveId] = useState<SectionId | null>(ids[0] ?? null);
  const key = ids.join(",");

  useEffect(() => {
    const sectionIds = key.split(",").filter(Boolean) as SectionId[];
    let frame = 0;
    let locked = false;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;

    const update = () => {
      frame = 0;
      const next = getActiveSection(sectionIds);

      if (next) {
        setActiveId(next);
      }
    };

    const unlock = () => {
      locked = false;
      clearTimeout(settleTimer);
    };

    const scheduleSettle = () => {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(unlock, SCROLL_SETTLE_MS);
    };

    const onScroll = () => {
      if (locked) {
        scheduleSettle();
        return;
      }

      if (!frame) {
        frame = window.requestAnimationFrame(update);
      }
    };

    const onNavigate = (event: Event) => {
      const id = (event as CustomEvent<string>).detail as SectionId;

      if (!sectionIds.includes(id)) {
        return;
      }

      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }

      locked = true;
      setActiveId(id);
      scheduleSettle();
    };

    // The user taking over the scroll ends a nav click's hold on the highlight.
    const onUserScroll = () => {
      if (locked) {
        unlock();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key)) {
        onUserScroll();
      }
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    window.addEventListener(SECTION_NAVIGATE_EVENT, onNavigate);
    window.addEventListener("wheel", onUserScroll, { passive: true });
    window.addEventListener("touchstart", onUserScroll, { passive: true });
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener(SECTION_NAVIGATE_EVENT, onNavigate);
      window.removeEventListener("wheel", onUserScroll);
      window.removeEventListener("touchstart", onUserScroll);
      window.removeEventListener("keydown", onKeyDown);
      clearTimeout(settleTimer);

      if (frame) {
        window.cancelAnimationFrame(frame);
      }
    };
  }, [key]);

  return activeId;
}
