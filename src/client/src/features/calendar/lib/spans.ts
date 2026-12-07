import type { CalendarEvent } from "./events";
import { dayKeyOf } from "./dates";
import { lastDayOf } from "./events";

export const SPAN_BAR_HEIGHT = 24;
export const SPAN_BAR_GAP = 3;

/** One piece of a multi-day event inside one week row. Columns are 1 to 7, Monday first. */
export interface SpanSegment {
  event: CalendarEvent;
  startCol: number;
  endCol: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
  /** 1-based row of the overlay; the same for the whole segment. */
  lane: number;
}

export interface WeekSpans {
  segments: SpanSegment[];
  lanes: number;
  /** Vertical space the day cells of this week keep free above their chips. */
  reserve: number;
}

/**
 * Cuts the multi-day events at the week's edges and stacks the pieces in lanes: sorted by start
 * column, longer first, each piece goes in the first lane that is free before its start column.
 */
export function layoutWeekSpans(weekKeys: string[], spans: CalendarEvent[]): WeekSpans {
  const monday = weekKeys[0]!;
  const sunday = weekKeys[6]!;
  const pieces: Omit<SpanSegment, "lane">[] = [];
  for (const event of spans) {
    const first = dayKeyOf(event.start);
    const last = lastDayOf(event);
    if (first > sunday || last < monday) continue;
    const startCol = first < monday ? 1 : weekKeys.indexOf(first) + 1;
    const endCol = last > sunday ? 7 : weekKeys.indexOf(last) + 1;
    pieces.push({ event, startCol, endCol, continuesBefore: first < monday, continuesAfter: last > sunday });
  }
  pieces.sort(
    (a, b) =>
      a.startCol - b.startCol ||
      b.endCol - b.startCol - (a.endCol - a.startCol) ||
      a.event.start.getTime() - b.event.start.getTime() ||
      a.event.id.localeCompare(b.event.id),
  );
  const laneEnds: number[] = [];
  const segments = pieces.map((piece) => {
    let lane = laneEnds.findIndex((end) => end < piece.startCol);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = piece.endCol;
    return { ...piece, lane: lane + 1 };
  });
  return { segments, lanes: laneEnds.length, reserve: laneEnds.length * (SPAN_BAR_HEIGHT + SPAN_BAR_GAP) };
}
