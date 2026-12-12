import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { SECTION_NAVIGATE_EVENT, scrollToSection, useScrollSpy } from "@/libs/scroll";

function makeRect(top: number): DOMRect {
  return {
    top,
    bottom: top,
    height: 0,
    left: 0,
    right: 0,
    width: 0,
    x: 0,
    y: top,
    toJSON: () => ({}),
  };
}

afterEach(() => {
  document.getElementById("activities")?.remove();
});

describe("scrollToSection", () => {
  it("updates the hash and applies the header offset", () => {
    const section = document.createElement("section");
    section.id = "activities";
    document.body.append(section);
    vi.spyOn(section, "getBoundingClientRect").mockReturnValue(makeRect(200));
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      getPropertyValue: (property: string) =>
        property === "--header-height" ? "80px" : "",
    } as CSSStyleDeclaration);
    const pushState = vi.spyOn(window.history, "pushState");

    scrollToSection("activities");

    expect(pushState).toHaveBeenCalledWith(null, "", "#activities");
    expect(window.scrollTo).toHaveBeenCalledWith({
      top: 104,
      behavior: "smooth",
    });

    section.remove();
  });

  it("scrolls immediately when reduced motion is preferred", () => {
    const section = document.createElement("section");
    section.id = "activities";
    document.body.append(section);
    vi.spyOn(section, "getBoundingClientRect").mockReturnValue(makeRect(0));
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
    } as MediaQueryList);

    scrollToSection("activities", { updateHash: false });

    expect(window.scrollTo).toHaveBeenCalledWith({
      top: 0,
      behavior: "auto",
    });

    section.remove();
  });

  it("does nothing when the target section is absent", () => {
    scrollToSection("missing-section");

    expect(window.scrollTo).not.toHaveBeenCalled();
  });
});

describe("useScrollSpy", () => {
  const ids = ["home", "about", "activities", "services", "help"] as const;
  // Section tops relative to the viewport; the header line is 56 + 16 + 8 = 80px.
  let tops: Record<string, number>;

  function mountSections() {
    for (const id of ids) {
      const section = document.createElement("section");
      section.id = id;
      vi.spyOn(section, "getBoundingClientRect").mockImplementation(() => makeRect(tops[id]));
      document.body.append(section);
    }
  }

  function scrollTo(next: Record<string, number>) {
    tops = next;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
  }

  beforeEach(() => {
    tops = { home: 0, about: 600, activities: 1200, services: 1800, help: 2400 };
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 0;
    });
    mountSections();
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const id of ids) document.getElementById(id)?.remove();
  });

  it("starts on the first section", () => {
    const { result } = renderHook(() => useScrollSpy([...ids]));
    expect(result.current).toBe("home");
  });

  it("picks the section whose top has reached the header, not the one above it (issue #164)", () => {
    const { result } = renderHook(() => useScrollSpy([...ids]));

    // About sits exactly under the header; Home's bottom edge still touches the line.
    scrollTo({ home: -528, about: 72, activities: 672, services: 1272, help: 1872 });
    expect(result.current).toBe("about");

    scrollTo({ home: -1128, about: -528, activities: 72.4, services: 672, help: 1272 });
    expect(result.current).toBe("activities");
  });

  it("highlights the clicked section at once and holds it until the scroll settles", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useScrollSpy([...ids]));

    act(() => {
      scrollToSection("services");
    });
    expect(result.current).toBe("services");

    // Passing Activities on the way does not steal the highlight.
    scrollTo({ home: -1100, about: -500, activities: 60, services: 700, help: 1300 });
    expect(result.current).toBe("services");

    // Once the smooth scroll settles, normal tracking resumes on the next scroll.
    act(() => {
      vi.advanceTimersByTime(200);
    });
    scrollTo({ home: -1728, about: -1128, activities: -528, services: 72, help: 672 });
    expect(result.current).toBe("services");
  });

  it("lets the user take over during a nav click's smooth scroll", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useScrollSpy([...ids]));

    act(() => {
      scrollToSection("help");
    });
    act(() => {
      window.dispatchEvent(new Event("wheel"));
    });
    scrollTo({ home: -528, about: 72, activities: 672, services: 1272, help: 1872 });
    expect(result.current).toBe("about");
  });

  it("keeps the clicked section through non-scrolling keys but not scrolling ones", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useScrollSpy([...ids]));

    act(() => {
      scrollToSection("help");
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
    });
    scrollTo({ home: -528, about: 72, activities: 672, services: 1272, help: 1872 });
    expect(result.current).toBe("help");

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown" }));
    });
    scrollTo({ home: -528, about: 72, activities: 672, services: 1272, help: 1872 });
    expect(result.current).toBe("about");
  });

  it("ignores navigation to ids it does not track and cleans up its listeners", () => {
    const remove = vi.spyOn(window, "removeEventListener");
    const { result, unmount } = renderHook(() => useScrollSpy([...ids]));

    act(() => {
      window.dispatchEvent(new CustomEvent(SECTION_NAVIGATE_EVENT, { detail: "elsewhere" }));
    });
    expect(result.current).toBe("home");

    unmount();
    expect(remove).toHaveBeenCalledWith("scroll", expect.any(Function));
    expect(remove).toHaveBeenCalledWith(SECTION_NAVIGATE_EVENT, expect.any(Function));
  });
});

