"use client";

import { useLocale } from "next-intl";
import { parseLocale } from "@/i18n/config";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { policyDisplay } from "@/features/participation-shared/policy-display";
import { participationInstant } from "@/features/participation-shared/locale";
import { RequestLayout, RequestResourceNotice, requestsHref } from "./RequestLayout";
import { requestMessages, requestStatus } from "./messages";
import { requestsApi } from "./requests-api";

function cardTitle(item: Awaited<ReturnType<typeof requestsApi.list>>["items"][number], locale: "vi" | "en") {
  const code = item.type === "non_activity_score_appeal" ? (item.criterionCode ?? /^(?:achievement:|assessment:)([1-6]\.\d+)$/.exec(item.subjectLabel)?.[1]) : undefined;
  if (!code) return item.type === "non_activity_score_appeal" && item.subjectLabel.startsWith("occurrence:") ? (locale === "vi" ? "Khiếu nại điểm đánh giá" : "Other score appeal") : item.subjectLabel;
  const label = policyDisplay(locale, item.subjectDisplay, "label", "");
  return `${locale === "vi" ? "Khiếu nại tiêu chí" : "Appeal for criterion"} ${code}${label ? ` – ${label}` : ""}`;
}
export function StudentRequestList() {
  const locale = parseLocale(useLocale());
  const [pages, setPages] = useState<(string | undefined)[]>([undefined]);
  const m = requestMessages[locale];
  const cursor = pages[pages.length - 1];
  const list = useAsyncResource(() => requestsApi.list(cursor), [cursor]);
  const data = list.data;
  const newRequest = requestsHref("/new");
  return <RequestLayout title={m.requests} locale={locale}>
    <div><Button href={newRequest}>{m.new}</Button></div>
    <RequestResourceNotice resource={list} locale={locale} />
    {data && data.items.length === 0 && <EmptyState title={m.empty} />}
    {!!data?.items.length && <ul className="divide-y divide-divider rounded-card border border-divider bg-surface">
      {data.items.map(item => <li key={item.requestId} className="flex flex-wrap justify-between gap-3 p-4 sm:p-5">
        <div className="min-w-0 space-y-1">
          <Link href={requestsHref(`/${item.requestId}`)} className="break-words font-semibold text-primary underline underline-offset-4">
            {item.subjectState === "legacy" ? `${m.legacy} · ${item.subjectLabel}` : cardTitle(item, locale)}
          </Link>
          <p className="text-sm text-text-muted">{item.requestId} · <time dateTime={item.submittedAt}>{participationInstant(item.submittedAt, locale)}</time></p>
        </div>
        <span className="self-start rounded-full bg-surface-muted px-3 py-1 text-sm font-medium">{requestStatus[locale][item.status]}</span>
      </li>)}
    </ul>}
    <div className="flex gap-2">
      {pages.length > 1 && <Button type="button" variant="outline" onClick={() => setPages(pages.slice(0, -1))}>{m.previous}</Button>}
      {data?.nextCursor && <Button type="button" variant="outline" onClick={() => setPages([...pages, data.nextCursor!])}>{m.more}</Button>}
    </div>
  </RequestLayout>;
}
