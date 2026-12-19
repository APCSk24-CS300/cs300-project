import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateRichDocument } from "@/mocks/utils/rich-document";
import { normalizeEditorDoc, type RichDoc } from "@/libs/rich-document";

// The same vectors run against the server validator (S/tests/unit/RichDocument.test.ts): the mock accepts and refuses the same documents.
type Case = { name: string; valid: boolean; doc: unknown; imageIds?: string[]; plainText?: string; firstPath?: string };
const cases = (JSON.parse(readFileSync("../specs/007-activity-management/samples/rich-doc-cases.json", "utf8")) as { cases: Case[] }).cases;

describe("mock rich-document validation (shared vectors)", () => {
  for (const c of cases) {
    it(`${c.valid ? "accepts" : "refuses"}: ${c.name}`, () => {
      const out = validateRichDocument(c.doc, { imageIds: new Set(c.imageIds ?? []) });
      if (c.valid) {
        expect(out.ok, out.ok ? "" : JSON.stringify(out.issues)).toBe(true);
        if (out.ok && c.plainText !== undefined) expect(out.plainText).toBe(c.plainText);
      } else {
        expect(out.ok).toBe(false);
        if (!out.ok) expect(out.issues[0]!.path).toBe(c.firstPath);
      }
    });
  }
});

describe("normalizeEditorDoc", () => {
  it("removes what the editor adds by itself so the server accepts the document", () => {
    const fromEditor = {
      type: "doc",
      content: [
        { type: "orderedList", attrs: { start: 1, type: null }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "a", marks: [{ type: "link", attrs: { href: "https://example.com", target: "_blank", rel: "noopener noreferrer nofollow", class: null } }, { type: "bold" }] }] }] }] },
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "T" }] },
        { type: "paragraph" },
        { type: "image", attrs: { attachmentId: "12", alt: null } },
      ],
    } as unknown as RichDoc;
    const clean = normalizeEditorDoc(fromEditor);
    expect(clean.content[0]!.attrs).toBeUndefined();
    expect(clean.content[3]).toEqual({ type: "image", attrs: { attachmentId: "12" } });
    expect(validateRichDocument(clean, { imageIds: new Set(["12"]) }).ok).toBe(true);
    expect(JSON.stringify(clean)).not.toMatch(/target|rel|class|null/);
  });

  it("keeps a numbered list start above 1", () => {
    const doc = normalizeEditorDoc({ type: "doc", content: [{ type: "orderedList", attrs: { start: 4 }, content: [{ type: "listItem", content: [{ type: "paragraph" }] }] }] });
    expect(doc.content[0]!.attrs).toEqual({ start: 4 });
  });
});
