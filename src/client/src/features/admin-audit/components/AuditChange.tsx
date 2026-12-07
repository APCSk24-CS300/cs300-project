"use client";

import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import type { AuditEntry } from "@/features/admin-audit/types/admin-audit";

/** How much of "before → after" a row shows before it is cut with "…". */
export const CHANGE_PREVIEW_LENGTH = 80;

const compact = (values: Record<string, unknown> | null) => (values ? JSON.stringify(values) : "—");

/** The one-line form of a change, and whether it had to be cut. */
export function previewOf(entry: AuditEntry): { text: string; cut: boolean } {
  const full = `${compact(entry.beforeValues)} → ${compact(entry.afterValues)}`;
  return full.length > CHANGE_PREVIEW_LENGTH ? { text: `${full.slice(0, CHANGE_PREVIEW_LENGTH)}…`, cut: true } : { text: full, cut: false };
}

/** The "Before and after" cell: a short line, and "More…" when there is more to read. */
export function ChangePreview({ entry, onMore }: { entry: AuditEntry; onMore: (entry: AuditEntry) => void }) {
  const { text, cut } = previewOf(entry);
  return (
    <div className="flex max-w-xs flex-col items-start gap-1">
      <span className="break-all font-mono text-xs text-text-muted">{text}</span>
      {cut ? (
        <button
          type="button"
          onClick={() => onMore(entry)}
          aria-label={`More… about ${entry.action} on ${entry.entityType} ${entry.entityId}`}
          className="min-h-6 text-xs font-semibold text-primary underline underline-offset-2"
        >
          More…
        </button>
      ) : null}
    </div>
  );
}

function Values({ title, values }: { title: string; values: Record<string, unknown> | null }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-sm font-semibold text-heading">{title}</h3>
      {values ? (
        <pre tabIndex={0} aria-label={`${title} values`} className="max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-divider bg-surface-muted p-3 font-mono text-xs text-text">
          {JSON.stringify(values, null, 2)}
        </pre>
      ) : (
        <p className="text-sm text-text-muted">Nothing recorded.</p>
      )}
    </div>
  );
}

/** One audit entry in full, read only: who did what to which record, why, and the values before and after. */
export function AuditEntryDialog({ entry, when, onClose }: { entry: AuditEntry | null; when: string; onClose: () => void }) {
  return (
    <Dialog open={entry !== null} title="Change details" onClose={onClose}>
      {entry ? (
        <div className="flex flex-col gap-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-text-muted">When</dt>
            <dd className="tabular-nums text-text">{when}</dd>
            <dt className="text-text-muted">Who</dt>
            <dd className="text-text">{entry.actorName}</dd>
            <dt className="text-text-muted">What</dt>
            <dd className="break-all font-mono text-[0.8125rem] text-text">{entry.action}</dd>
            <dt className="text-text-muted">On</dt>
            <dd className="break-all text-text">
              {entry.entityType} {entry.entityId}
            </dd>
            <dt className="text-text-muted">Reason</dt>
            <dd className="break-words text-text">{entry.reason || "—"}</dd>
          </dl>
          <Values title="Before" values={entry.beforeValues} />
          <Values title="After" values={entry.afterValues} />
          <div className="flex justify-end border-t border-divider pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
