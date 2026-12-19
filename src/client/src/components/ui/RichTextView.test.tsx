import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { RichTextView } from "@/components/ui/RichTextView";
import type { RichDoc } from "@/libs/rich-document";
import { expectNoA11yViolations, render, screen, waitFor } from "../../../tests/test-utils";

type Case = { name: string; valid: boolean; doc: RichDoc; imageIds?: string[]; plainText?: string };
const cases = (JSON.parse(readFileSync("../specs/007-activity-management/samples/rich-doc-cases.json", "utf8")) as { cases: Case[] }).cases;

const para = (...content: object[]) => ({ type: "paragraph", content }) as never;
const text = (t: string, ...marks: object[]) => ({ type: "text", text: t, ...(marks.length ? { marks } : {}) });

describe("RichTextView images (D-097)", () => {
  // jsdom has no layout: these check the rules that keep the shape. The measured result is in the pull request notes.
  const loadImage = async () => new Blob(["x"], { type: "image/png" });
  const picture = (alt: string, textAlign?: string): RichDoc => ({ type: "doc", content: [{ type: "image", attrs: { attachmentId: "1", alt, ...(textAlign ? { textAlign } : {}) } }] });

  it.each(["wide", "tall", "small"])("a %s image keeps its own size and shape: it only shrinks", async (alt) => {
    render(<RichTextView doc={picture(alt)} loadImage={loadImage} />);
    const img = await screen.findByRole("img", { name: alt });
    expect(img).toHaveClass("block", "h-auto", "w-auto", "max-w-full", "max-h-96");
    expect(img.className).not.toMatch(/(^| )(w-full|h-full|min-w-|object-fill)/);
    for (const attribute of ["width", "height", "style"]) expect(img).not.toHaveAttribute(attribute);
    expect(img.parentElement!.className).not.toMatch(/flex|grid/);
  });

  it.each([[undefined, "center", "mx-auto"], ["left", "left", "mr-auto"], ["center", "center", "mx-auto"], ["right", "right", "ml-auto"], ["justify", "center", "mx-auto"], ["x;float:left", "center", "mx-auto"]])(
    "alignment %s is shown as %s with a fixed class",
    async (value, shown, className) => {
      render(<RichTextView doc={picture("p", value)} loadImage={loadImage} />);
      const img = await screen.findByRole("img", { name: "p" });
      expect(img).toHaveClass(className);
      expect(img.parentElement).toHaveAttribute("data-image-align", shown);
      expect(img.outerHTML).not.toContain("float");
    },
  );
});

describe("RichTextView (D-046 to D-048)", () => {
  it("renders every accepted case of the shared vectors without a warning and without axe violations", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const c of cases.filter((x) => x.valid)) {
      const loadImage = () => new Promise<Blob>(() => {}); // never settles: this test is about the markup
      const { container, unmount } = render(<RichTextView doc={c.doc} loadImage={loadImage} />);
      if (c.plainText) expect(container.textContent, c.name).toContain(c.plainText.split("\n")[0]);
      await expectNoA11yViolations(container);
      unmount();
    }
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it("renders headings, lists, bold and italic as elements", () => {
    const doc: RichDoc = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Plan" }] },
        { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Part" }] },
        para(text("bold", { type: "bold" }), text(" and "), text("italic", { type: "italic" })),
        { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [para(text("third"))] }] },
        { type: "bulletList", content: [{ type: "listItem", content: [para(text("dot"))] }] },
      ],
    };
    render(<RichTextView doc={doc} />);
    expect(screen.getByRole("heading", { level: 3, name: "Plan" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 4, name: "Part" })).toBeInTheDocument();
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(screen.getByText("italic").tagName).toBe("EM");
    expect(screen.getByText("third").closest("ol")).toHaveAttribute("start", "3");
    expect(screen.getByText("dot").closest("ul")).not.toBeNull();
  });

  it("every link opens in a new tab with rel noopener noreferrer whatever the document stores", () => {
    const doc = { type: "doc", content: [para(text("site", { type: "link", attrs: { href: "https://example.com/x", rel: "nofollow", target: "_self" } }))] } as unknown as RichDoc;
    render(<RichTextView doc={doc} />);
    const link = screen.getByRole("link", { name: "site" });
    expect(link).toHaveAttribute("href", "https://example.com/x");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("only https links become links: http, javascript, data and relative addresses are shown as plain text", () => {
    const hrefs = ["http://example.com", "javascript:alert(1)", "data:text/html,x", "/admin", "//evil.example"];
    const doc = { type: "doc", content: hrefs.map((href, i) => para(text(`bad${i}`, { type: "link", attrs: { href } }))) } as unknown as RichDoc;
    render(<RichTextView doc={doc} />);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    hrefs.forEach((_, i) => expect(screen.getByText(`bad${i}`)).toBeInTheDocument());
  });

  it("markup in text is text, never HTML", () => {
    const doc: RichDoc = { type: "doc", content: [para(text('<img src=x onerror="alert(1)"><script>alert(1)</script>'))] };
    const { container } = render(<RichTextView doc={doc} />);
    expect(container.querySelector("img, script")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
  });

  it("an image is fetched with the loader, shown through a blob URL, and the URL is revoked when it unmounts (D-074)", async () => {
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:poster");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const loadImage = vi.fn(async () => new Blob(["x"], { type: "image/png" }));
    const doc: RichDoc = { type: "doc", content: [{ type: "image", attrs: { attachmentId: "12", alt: "Poster" } }] };
    const { unmount } = render(<RichTextView doc={doc} loadImage={loadImage} />);
    expect(screen.getByRole("img", { name: "Loading image" })).toBeInTheDocument();
    const img = await screen.findByRole("img", { name: "Poster" });
    expect(img).toHaveAttribute("src", "blob:poster");
    expect(loadImage).toHaveBeenCalledWith("12");
    expect(create).toHaveBeenCalledTimes(1);
    expect(revoke).not.toHaveBeenCalled();
    unmount();
    expect(revoke).toHaveBeenCalledWith("blob:poster");
    create.mockRestore();
    revoke.mockRestore();
  });

  it("an image that cannot be loaded, or has no loader, is the 'Image removed' placeholder", async () => {
    const doc: RichDoc = { type: "doc", content: [{ type: "image", attrs: { attachmentId: "12" } }] };
    const failing = render(<RichTextView doc={doc} loadImage={async () => Promise.reject(new Error("404"))} />);
    expect(await screen.findByRole("img", { name: "Image removed" })).toBeInTheDocument();
    failing.unmount();
    render(<RichTextView doc={doc} />);
    await waitFor(() => expect(screen.getByRole("img", { name: "Image removed" })).toBeInTheDocument());
  });

  it("an empty or missing document renders nothing", () => {
    const a = render(<RichTextView doc={null} />);
    expect(a.container).toBeEmptyDOMElement();
    const b = render(<RichTextView doc={{ type: "doc", content: [] }} />);
    expect(b.container).toBeEmptyDOMElement();
  });
});
