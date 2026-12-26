import { describe, expect, it } from "vitest";
import { NavItemIcon } from "@/components/icons/NavIcons";
import { flattenNav, NAVIGATION } from "@/libs/navigation";
import { render } from "../../../tests/test-utils";

function iconMarkup(id: string): string {
  const { container, unmount } = render(<NavItemIcon id={id} />);
  const markup = container.querySelector("svg")?.innerHTML ?? "";
  unmount();
  return markup;
}

describe("NavItemIcon", () => {
  it("gives every administrator destination a distinct, dedicated icon", () => {
    const items = flattenNav(NAVIGATION.administrator);
    const defaultMarkup = iconMarkup("__unknown__");
    const markups = items.map((item) => {
      const markup = iconMarkup(item.id);
      expect(markup, `${item.id} should not use the fallback icon`).not.toBe(defaultMarkup);
      return markup;
    });

    expect(new Set(markups).size).toBe(items.length);
  });
});
