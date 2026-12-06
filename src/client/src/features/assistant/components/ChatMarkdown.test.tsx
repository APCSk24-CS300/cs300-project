import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ChatMarkdown } from "@/features/assistant/components/ChatMarkdown";

describe("ChatMarkdown", () => {
  it("renders bold, italic and inline code without the Markdown marks", () => {
    const { container } = render(<ChatMarkdown text="You need **5 points**, see *Activities* or `DRS`." />);
    expect(container.textContent).toBe("You need 5 points, see Activities or DRS.");
    expect(screen.getByText("5 points").tagName).toBe("STRONG");
    expect(screen.getByText("Activities").tagName).toBe("EM");
    expect(screen.getByText("DRS").tagName).toBe("CODE");
  });

  it("renders bullet and numbered lists", () => {
    render(<ChatMarkdown text={"Open now:\n* Blood donation\n* Green Sunday\n\nSteps:\n1. Open Activities\n2. Select Register"} />);
    const lists = screen.getAllByRole("list");
    expect(lists).toHaveLength(2);
    expect(lists[0].tagName).toBe("UL");
    expect(lists[1].tagName).toBe("OL");
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Blood donation",
      "Green Sunday",
      "Open Activities",
      "Select Register",
    ]);
  });

  it("shows a heading as a bold line and keeps line breaks inside a paragraph", () => {
    const { container } = render(<ChatMarkdown text={"### Training points\nLine one\nLine two"} />);
    expect(screen.getByText("Training points").className).toContain("font-semibold");
    expect(container.textContent).toContain("Line one");
  });

  it("never renders HTML from the reply", () => {
    const { container } = render(<ChatMarkdown text={'<img src=x onerror="alert(1)"> **<b>hi</b>** [click](javascript:alert(1))'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("click");
  });

  it("renders a GitHub-style table", () => {
    render(<ChatMarkdown text={"| Activity | Seats |\n| --- | --- |\n| Clean-Up Day | 100 |"} />);
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "100" })).toBeInTheDocument();
  });

  it("nests bullet details under a numbered item instead of numbering them", () => {
    const { container } = render(
      <ChatMarkdown
        text={"1. **Presentation Techniques**\n    * **Seats left:** 45\n    * **Closes:** 4 Dec\n2. **Campus Clean-Up Day**\n    * **Seats left:** 100"}
      />,
    );
    const outer = container.querySelector("ol")!;
    expect(outer.parentElement?.tagName).toBe("DIV");
    const topItems = Array.from(outer.children);
    expect(topItems).toHaveLength(2);
    expect(topItems[0].querySelectorAll(":scope > ul > li")).toHaveLength(2);
    expect(topItems[1].querySelectorAll(":scope > ul > li")).toHaveLength(1);
    expect(topItems[1].querySelector("ul li")?.textContent).toBe("Seats left: 100");
  });

  it("leaves snake_case and lone asterisks alone", () => {
    const { container } = render(<ChatMarkdown text="Use ai_chat with 2 * 3 points" />);
    expect(container.textContent).toBe("Use ai_chat with 2 * 3 points");
    expect(container.querySelector("em")).toBeNull();
  });
});
