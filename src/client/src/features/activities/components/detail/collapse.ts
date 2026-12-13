/** Heights of a collapsed description: the desktop and the phone layout of the activity page. */
export const COLLAPSED_HEIGHT = { wide: 560, narrow: 170 } as const;

/**
 * Content only a little taller than the limit is shown whole: hiding a line or two behind a button helps no one. The limit is in CSS pixels
 * and is read from the clipping box, so it follows the layout the page actually uses.
 */
export const COLLAPSE_SLACK = 48;

export interface CollapseState {
  /** The clipping box limits the height. */
  clamped: boolean;
  /** The "Show full description" / "Show less" button and the fade. */
  showToggle: boolean;
}

/**
 * Whether a description of `contentHeight` px is shortened under a `limit` px box. Unmeasured content (0, as on the server) is never
 * cut, and short content is never collapsed.
 */
export function collapseState(contentHeight: number, limit: number, expanded: boolean): CollapseState {
  const overflows = contentHeight > 0 && limit > 0 && contentHeight > limit + COLLAPSE_SLACK;
  if (!overflows) return { clamped: false, showToggle: false };
  return { clamped: !expanded, showToggle: true };
}

/** The text column is at least this wide (px) in the desktop layout; narrower columns use the phone height. */
export const WIDE_TEXT_MIN_WIDTH = 440;

export function collapseLimit(textWidth: number): number {
  return textWidth >= WIDE_TEXT_MIN_WIDTH ? COLLAPSED_HEIGHT.wide : COLLAPSED_HEIGHT.narrow;
}
