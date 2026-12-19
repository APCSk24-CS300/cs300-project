"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Warns before leaving a page with unsaved changes. While `dirty` is true:
 * - a click on an in-app link is held back and `open` becomes true (the page shows the dialog);
 * - the browser's back button is held back the same way;
 * - closing or reloading the tab shows the browser's own warning.
 * `stay` closes the dialog and keeps editing; `leave` goes where the manager was heading.
 * Buttons and `router.push` calls made by the page itself are not intercepted, so a save that navigates is never blocked.
 */
export function useUnsavedChangesGuard(dirty: boolean) {
  const router = useRouter();
  const [target, setTarget] = useState<string | "back" | null>(null);
  const leaving = useRef(false);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      setTarget(`${url.pathname}${url.search}${url.hash}`);
    };
    // Back button: add one history entry with the same URL and state (Next needs its own state kept) and catch the step back onto the old one.
    window.history.pushState(window.history.state, "", window.location.href);
    const onPopState = () => {
      if (leaving.current) return;
      setTarget("back");
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPopState);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  const stay = useCallback(() => {
    // The back button already consumed the extra entry: put it back so the next press is held back as well.
    if (target === "back") window.history.pushState(window.history.state, "", window.location.href);
    setTarget(null);
  }, [target]);

  const leave = useCallback(() => {
    const where = target;
    leaving.current = true;
    setTarget(null);
    if (where === "back") window.history.back();
    else if (where) router.push(where);
  }, [target, router]);

  return { open: target !== null, stay, leave };
}
