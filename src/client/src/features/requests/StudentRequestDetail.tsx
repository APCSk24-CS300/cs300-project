"use client";

import { useLocale } from "next-intl";
import { parseLocale } from "@/i18n/config";

import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { appealSubjectLabel } from "./workflow-copy";
import { criterionText } from "../participation-shared/criterion-options";
import { policyDisplay } from "@/features/participation-shared/policy-display";
import { participationInstant } from "@/features/participation-shared/locale";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { RequestLayout, RequestResourceNotice } from "./RequestLayout";
import { requestMessages, requestStatus } from "./messages";
import { semesterLabel } from "../participation-shared/semester-label";
import { historyApi } from "../student-participation/history-api";
import { requestsApi } from "./requests-api";
import { StudentRequestActions } from "./StudentRequestActions";

export function StudentRequestDetail({ requestId }: { requestId: string }) {
  const locale = parseLocale(useLocale());
  const [preview, setPreview] = useState<{ name: string; url: string }>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<"error" | "unavailableFile" | "denied">();
  const fetching = useRef(false);
  const m = requestMessages[locale];
  const resource = useAsyncResource(() => requestsApi.detail(requestId), [requestId]);
  const detail = resource.data;
  const subject = detail?.subjectDetails;
  const policySubject = subject && "policySubject" in subject ? subject.policySubject : undefined;
  const criterion = policySubject && (policySubject.criterionCode ?? /^(?:achievement:|assessment:)([1-6]\.\d+)$/.exec(policySubject.subjectRef)?.[1]);
  const criterionName = policyDisplay(locale, policySubject?.criterionDisplay??policySubject?.display, "label", "");
  const appealTitle = criterion ? `${locale === "vi" ? "Khiếu nại tiêu chí" : "Appeal for criterion"} ${criterion}${criterionName ? ` – ${criterionName}` : ""}` : undefined;
  const terms = useAsyncResource(historyApi.semesters, [], !!detail?.request.semesterId);
  const term = terms.data?.find(item=>item.semesterId===detail?.request.semesterId);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  async function retrieve(id: string, name: string, disposition: "inline" | "attachment") {
    if (fetching.current) return;
    fetching.current = true;
    setBusy(id);
    setError(undefined);
    try {
      const blob = await requestsApi.evidence(requestId, id, disposition);
      const url = URL.createObjectURL(blob);
      if (disposition === "inline") setPreview({ name, url });
      else {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = name;
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
      }
    } catch (cause) {
      const status = isApiError(cause) ? cause.status : 0;
      setError(status === 410 ? "unavailableFile" : [401, 403, 404].includes(status) ? "denied" : "error");
    } finally {
      fetching.current = false;
      setBusy(undefined);
    }
  }

  return <RequestLayout title={m.details} locale={locale} back>
    <RequestResourceNotice resource={resource} locale={locale} />
    {detail && <>
      <article className="space-y-4 rounded-card border border-divider bg-surface p-4 sm:p-6">
        <h2 className="break-words text-xl font-semibold text-heading">{appealTitle ?? appealSubjectLabel(locale, policySubject,detail.request.subjectLabel)}</h2>
        <p className="whitespace-pre-wrap break-words">{detail.description}</p>
        <dl className="grid grid-cols-2 gap-2 border-t border-divider pt-4 text-sm">
          <dt>{m.status}</dt><dd>{requestStatus[locale][detail.request.status]}</dd>
          <dt>{m.date}</dt><dd><time dateTime={detail.request.submittedAt}>{participationInstant(detail.request.submittedAt, locale)}</time></dd>
          {detail.request.semesterId && <><dt>{m.term}</dt><dd>{term ? semesterLabel(term.name,locale,term.academicYear) : "—"}</dd></>}
        </dl>
        {detail.request.subjectState === "legacy" && <Alert>{m.legacyLimited}</Alert>}
        {detail.legacyResponse && <p className="whitespace-pre-wrap">{detail.legacyResponse}</p>}
      </article>
      <StudentRequestActions key={detail.request.version} detail={detail} locale={locale} reload={resource.retry} />
      {error && <Alert variant="error">{m[error]}</Alert>}
      {!!detail.revisions.length && <section className="space-y-3" aria-label={m.history}>
        <h2 className="text-lg font-semibold text-heading">{m.history}</h2>
        {detail.revisions.map(revision => <article key={revision.revisionId} className="space-y-3 rounded-card border border-divider bg-surface p-4">
          <h3 className="font-semibold"><time dateTime={revision.recordedAt}>{participationInstant(revision.recordedAt, locale)}</time></h3>
          {revision.description !== detail.description && <p className="whitespace-pre-wrap break-words">{revision.description}</p>}
          <p className="text-sm text-text-muted">{revision.proposedRule ? `${m.rule} · ${criterionText(locale,revision.proposedRuleDisplay,undefined,revision.proposedRule.ruleKey)}` : m.noRule}</p>
          {!!revision.evidence.length && <ul className="divide-y divide-divider" aria-label={m.submittedFiles}>
            {revision.evidence.map(evidence => <li key={evidence.evidenceId} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 break-all text-sm">{evidence.file.fileName}</span>
              {evidence.availability === "available" ? <div className="flex gap-2">
                <Button type="button" size="sm" variant="ghost" aria-label={`${m.preview} ${evidence.file.fileName}`} disabled={!!busy}
                  onClick={() => void retrieve(evidence.evidenceId, evidence.file.fileName, "inline")}>{m.preview}</Button>
                <Button type="button" size="sm" variant="outline" aria-label={`${m.download} ${evidence.file.fileName}`} disabled={!!busy}
                  onClick={() => void retrieve(evidence.evidenceId, evidence.file.fileName, "attachment")}>{m.download}</Button>
              </div> : <span className="text-sm text-text-muted">{m.unavailableFile}</span>}
            </li>)}
          </ul>}
        </article>)}
      </section>}
    </>}
    <Dialog title={preview?.name ?? m.preview} open={!!preview} onClose={() => setPreview(undefined)}>
      {preview && <iframe title={preview.name} src={preview.url} sandbox="" className="h-[60vh] w-full border-0" />}
      <Button className="mt-3" type="button" variant="outline" onClick={() => setPreview(undefined)}>{m.back}</Button>
    </Dialog>
  </RequestLayout>;
}
