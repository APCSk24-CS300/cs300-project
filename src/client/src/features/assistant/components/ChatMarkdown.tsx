import { Fragment, type ReactNode } from "react";

/**
 * Renders the small Markdown subset the assistant writes: paragraphs, headings, bullet and numbered lists,
 * bold, italic and inline code. It builds React elements only (no HTML injection), so model output can never
 * add tags, scripts or attributes. Links are shown as their text, because the assistant has no URLs to offer.
 */

type ListItem = { level: number; text: string };
type Block =
  | { kind: "paragraph"; lines: string[] }
  | { kind: "heading"; text: string }
  | { kind: "list"; ordered: boolean; start: number; items: ListItem[] };

const BULLET = /^(\s*)[-*•+]\s+(.*)$/;
const NUMBERED = /^(\s*)(\d{1,3})[.)]\s+(.*)$/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;

function levelOf(indent: string): number {
  return Math.min(2, Math.floor(indent.replace(/\t/g, "  ").length / 2));
}

export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] | null = null;
  let list: Extract<Block, { kind: "list" }> | null = null;

  const close = () => {
    if (paragraph) blocks.push({ kind: "paragraph", lines: paragraph });
    if (list) blocks.push(list);
    paragraph = null;
    list = null;
  };

  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (line.trim() === "" || RULE.test(line)) {
      close();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      close();
      blocks.push({ kind: "heading", text: heading[1] });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    if (bullet || numbered) {
      const ordered = numbered !== null;
      const indent = (bullet ?? numbered)![1];
      const itemText = bullet ? bullet[2] : numbered![3];
      const level = levelOf(indent);
      // A nested item keeps the outer list; a new top-level list type starts a new list.
      if (!list || (level === 0 && list.ordered !== ordered)) {
        close();
        list = { kind: "list", ordered, start: numbered ? Number(numbered[2]) : 1, items: [] };
      }
      list.items.push({ level, text: itemText });
      continue;
    }
    if (list && /^\s+\S/.test(line)) {
      // An indented continuation line belongs to the previous list item.
      list.items[list.items.length - 1].text += ` ${line.trim()}`;
      continue;
    }
    if (list) close();
    (paragraph ??= []).push(line.trim());
  }
  close();
  return blocks;
}

const INLINE = /(\*\*([^*]+?)\*\*|__([^_]+?)__|`([^`]+)`|\*([^*\s](?:[^*]*[^*\s])?)\*|\[([^\]]+)\]\(([^)\s]+)\))/;

export function renderInline(text: string, keyPrefix = "i"): ReactNode[] {
  const nodes: ReactNode[] = [];
  let rest = text;
  let index = 0;
  while (rest.length > 0) {
    const match = INLINE.exec(rest);
    if (!match) {
      nodes.push(rest);
      break;
    }
    if (match.index > 0) nodes.push(rest.slice(0, match.index));
    const key = `${keyPrefix}-${index++}`;
    const [, , bold, boldAlt, code, italic, linkText] = match;
    if (bold !== undefined || boldAlt !== undefined) {
      nodes.push(
        <strong key={key} className="font-semibold">
          {renderInline(bold ?? boldAlt, key)}
        </strong>,
      );
    } else if (code !== undefined) {
      nodes.push(
        <code key={key} className="rounded bg-surface px-1 py-0.5 font-mono text-[13px]">
          {code}
        </code>,
      );
    } else if (italic !== undefined) {
      nodes.push(<em key={key}>{renderInline(italic, key)}</em>);
    } else {
      nodes.push(<Fragment key={key}>{renderInline(linkText, key)}</Fragment>);
    }
    rest = rest.slice(match.index + match[0].length);
  }
  return nodes;
}

const LEVEL_INDENT = ["", "ml-5", "ml-10"];

export function ChatMarkdown({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2">
      {parseBlocks(text).map((block, b) => {
        if (block.kind === "heading") {
          return (
            <p key={b} className="font-semibold">
              {renderInline(block.text, `h${b}`)}
            </p>
          );
        }
        if (block.kind === "paragraph") {
          return (
            <p key={b}>
              {block.lines.map((line, l) => (
                <Fragment key={l}>
                  {l > 0 ? <br /> : null}
                  {renderInline(line, `p${b}-${l}`)}
                </Fragment>
              ))}
            </p>
          );
        }
        const ListTag = block.ordered ? "ol" : "ul";
        return (
          <ListTag
            key={b}
            start={block.ordered && block.start !== 1 ? block.start : undefined}
            className={block.ordered ? "flex list-decimal flex-col gap-1 pl-5" : "flex list-disc flex-col gap-1 pl-5"}
          >
            {block.items.map((item, i) => (
              <li key={i} className={LEVEL_INDENT[item.level]}>
                {renderInline(item.text, `l${b}-${i}`)}
              </li>
            ))}
          </ListTag>
        );
      })}
    </div>
  );
}
