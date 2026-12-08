"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { participationInstant, type ParticipationLocale } from "../participation-shared/locale";
import { attendanceApi } from "./attendance-api";
import { attendanceB2 } from "./attendance-b2-messages";
import { AttendanceResource } from "./AttendanceScreen";
import { ParticipationPager } from "./ParticipationPager";

export function AttendanceHistory({ activityId, locale }: { activityId: string; locale: ParticipationLocale }) {
  const m = attendanceB2[locale];
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const history = useAsyncResource(() => attendanceApi.history(activityId, page), [activityId, page], open);
  const data = history.data;
  const entries = data?.items ?? [];

  return <SurfaceCard className="space-y-3 p-5">
    <Button variant="activity" aria-expanded={open} aria-controls={open ? panelId : undefined}
      onClick={() => setOpen(value => !value)}>{m.history}</Button>
    {open && <section id={panelId} aria-label={m.history} className="space-y-3">
      <AttendanceResource resource={history} copy={m}>
        {entries.length === 0 ? <EmptyState title={m.historyEmpty} /> : <ul className="divide-y divide-divider">
          {entries.map(({ auditId, change, actorUserId, occurredAt, reason }) => {
            if ("version" in change) return <li key={auditId} className="space-y-2 py-3">
              <h3 className="font-medium text-heading">{locale === "vi" ? "Đã xác nhận phiên bản" : "Confirmed version"} {change.version}</h3>
              <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                <div><dt className="text-text-muted">{m.actor}</dt><dd className="break-words">{actorUserId}</dd></div>
                <div><dt className="text-text-muted">{m.recordedAt}</dt><dd>
                  <time dateTime={occurredAt}>{participationInstant(occurredAt, locale)}</time></dd></div>
              </dl>
            </li>;
            return <li key={auditId} className="space-y-2 py-3">
              <h3 className="font-medium text-heading">{m.operations[change.operation]} · {m.session} {change.sessionId}</h3>
              <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div><dt className="text-text-muted">{m.actor}</dt><dd className="break-words">{actorUserId}</dd></div>
                <div><dt className="text-text-muted">{m.recordedAt}</dt><dd>
                  <time dateTime={occurredAt}>{participationInstant(occurredAt, locale)}</time></dd></div>
                <div><dt className="text-text-muted">{m.added}</dt><dd>{change.addedRegistrationIds.length}</dd></div>
                <div><dt className="text-text-muted">{m.removed}</dt><dd>{change.removedRegistrationIds.length}</dd></div>
                {reason && <div className="sm:col-span-2"><dt className="text-text-muted">{m.reason}</dt>
                  <dd className="break-words">{reason}</dd></div>}
              </dl>
              <details className="text-sm">
                <summary className="w-fit cursor-pointer font-medium text-primary">{m.historyDetails}</summary>
                <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                  <div><dt className="text-text-muted">{m.historyBefore}</dt><dd>{m[change.beforeState]} · {change.beforeRevision}</dd></div>
                  <div><dt className="text-text-muted">{m.historyAfter}</dt><dd>{m[change.afterState]} · {change.afterRevision}</dd></div>
                  <div><dt className="text-text-muted">{m.addedReferences}</dt>
                    <dd className="break-words">{change.addedRegistrationIds.join(", ") || "—"}</dd></div>
                  <div><dt className="text-text-muted">{m.removedReferences}</dt>
                    <dd className="break-words">{change.removedRegistrationIds.join(", ") || "—"}</dd></div>
                </dl>
              </details>
            </li>;
          })}
        </ul>}
        {data && <ParticipationPager locale={locale} page={data.pagination.page}
          totalPages={data.pagination.totalPages} onChange={setPage} />}
      </AttendanceResource>
    </section>}
  </SurfaceCard>;
}
