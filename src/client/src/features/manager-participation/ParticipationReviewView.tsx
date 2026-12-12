"use client";

import { useRef, useState } from "react";
import { DataTable } from "@/components/ui/DataTable";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { useIsMockMode } from "@/mocks/MockProvider";
import { participationInstant, type ParticipationLocale } from "../participation-shared/locale";
import { attendanceMessages } from "./attendance-messages";
import { reviewMessages } from "./review-messages";
import { getMockVerificationReceipt, getParticipationReview, verifyMockParticipation } from "./participation-review-api";
import { ParticipationPager } from "./ParticipationPager";

export function ParticipationReviewView({ activityId, locale }: { activityId: string; locale: ParticipationLocale }) {
  const messages = reviewMessages[locale];
  const common = attendanceMessages[locale];
  const mockMode = useIsMockMode();
  const [page, setPage] = useState(1);
  const [confirmation, setConfirmation] = useState<{ revision: string; count: number }>();
  const [pending, setPending] = useState(false);
  const [errorCode, setError] = useState<string | null>(null);
  const [receiptId, setReceiptId] = useState("");
  const [receiptOpen, setReceiptOpen] = useState(false);
  const submitting = useRef(false);
  const review = useAsyncResource(() => getParticipationReview(activityId, page), [activityId, page]);
  const data = review.data;
  const blockerMessage = (code: string) => {
    const label = messages[code as keyof typeof messages];
    return typeof label === "string" ? label : undefined;
  };

  const error = errorCode === null ? "" : errorCode === "FORBIDDEN" ? common.FORBIDDEN : blockerMessage(errorCode) ?? messages.failed;

  async function confirm() {
    if (!mockMode || !confirmation || submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError(null);
    try {
      const receipt = await verifyMockParticipation(activityId, confirmation.revision);
      setReceiptId(receipt.verificationId);
      setPage(1);
      review.retry();
      setConfirmation(undefined);
    } catch (failure) {
      const code = isApiError(failure) ? failure.code : "";
      if (["PRECONDITION_FAILED", "STALE_PREVIEW", "SCORING_CONFIGURATION_REQUIRED"].includes(code)) {
        setError(code === "SCORING_CONFIGURATION_REQUIRED" ? code : "refresh");
        setConfirmation(undefined);
        review.retry();
      } else {
        setError(code === "FORBIDDEN" ? code : blockerMessage(code) ? code : "failed");
      }
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <section className="space-y-4" aria-label={messages.title}>
      <h2 className="text-xl font-semibold">{messages.title}</h2>
      {review.status === "loading" && <LoadingState label={common.loading} />}
      {!data && review.status !== "loading" && (
        isApiError(review.error) && review.error.code === "INVALID_STATE"
          ? <EmptyState title={messages.INVALID_STATE} />
          : <ErrorState title={review.status === "forbidden" ? common.FORBIDDEN : common.error} onRetry={review.retry} retryLabel={common.retry} />
      )}
      {error && !confirmation && <Alert variant="error">{error}</Alert>}
      {mockMode && receiptId && <div className="space-y-2">
        <Alert variant="success">{messages.success}</Alert>
        <Button variant="secondary" onClick={() => setReceiptOpen(true)}>{messages.viewReceipt}</Button>
      </div>}
      {data && <>
        <p className="font-semibold">{data.status ? messages[data.status] : messages.unknown}</p>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt>{messages.completed}</dt><dd>{participationInstant(data.completedAt, locale)}</dd></div>
          <div><dt>{messages.deadline}</dt><dd>{participationInstant(data.deadlineAt, locale)}</dd></div>
          {(Object.keys(data.counts) as (keyof typeof data.counts)[]).map(key =>
            <div key={key}><dt>{messages[key]}</dt><dd>{data.counts[key]}</dd></div>)}
        </dl>
        {data.blockers.map(code => <Alert key={code}>{blockerMessage(code) ?? code}</Alert>)}
        <DataTable caption={messages.title} rows={data.candidates.items} rowKey={row => row.registrationId}
          empty={<EmptyState title={messages.empty} />} columns={[
            { key: "student", header: common.student, cell: row => `${row.studentName} (${row.studentNumber})` },
            { key: "sessions", header: messages.count, cell: row => `${row.eligibleAttendedCount} / ${row.minimumAttendedCount}` },
          ]} />
        <ParticipationPager page={page} totalPages={data.candidates.pagination.totalPages} onChange={setPage} locale={locale} />
        {mockMode && data.counts.outstanding > 0 && data.blockers.length === 0 &&
          <Button onClick={() => { setError(null); setConfirmation({ revision: data.revision, count: data.counts.outstanding }); }}>
            {data.counts.verified ? messages.supplemental : messages.verify}
          </Button>}
      </>}
      {mockMode && <>
        <ConfirmDialog open={Boolean(confirmation)} title={messages.confirmTitle} cancelLabel={messages.cancel}
          confirmLabel={pending ? messages.submitting : messages.confirm} confirmDisabled={pending}
          onCancel={() => { if (!submitting.current) { setConfirmation(undefined); setError(null); } }} onConfirm={() => void confirm()}>
          {confirmation && <p>{messages.confirmAll(confirmation.count)}</p>}
          {error && confirmation && <Alert variant="error">{error}</Alert>}
        </ConfirmDialog>
        <Dialog open={receiptOpen} title={messages.receipt} onClose={() => setReceiptOpen(false)}>
          {receiptOpen && <ReceiptDetails activityId={activityId} id={receiptId} locale={locale} />}
          <Button variant="ghost" className="mt-4" onClick={() => setReceiptOpen(false)}>{messages.close}</Button>
        </Dialog>
      </>}
    </section>
  );
}

function ReceiptDetails({ activityId, id, locale }: { activityId: string; id: string; locale: ParticipationLocale }) {
  const m = reviewMessages[locale];
  const common = attendanceMessages[locale];
  const [page, setPage] = useState(1);
  const receipt = useAsyncResource(() => getMockVerificationReceipt(activityId, id, page), [activityId, id, page]);
  if (receipt.status === "loading") return <LoadingState label={common.loading} />;
  if (!receipt.data) {
    return <ErrorState title={receipt.status === "forbidden" ? common.FORBIDDEN : common.error}
      onRetry={receipt.retry} retryLabel={common.retry} />;
  }
  const data = receipt.data;
  return <div className="space-y-4">
    <Alert variant={data.late ? "warning" : "success"}>{data.late ? m.late : m.onTime}</Alert>
    <dl className="grid grid-cols-2 gap-3 text-sm">
      <div><dt>{m.receiptId}</dt><dd>{data.verificationId}</dd></div>
      <div><dt>{m.verifiedAt}</dt><dd>{participationInstant(data.verifiedAt, locale)}</dd></div>
      <div><dt>{m.deadline}</dt><dd>{participationInstant(data.deadlineAt, locale)}</dd></div>
      <div><dt>{m.processed}</dt><dd>{data.processedCount}</dd></div>
      <div><dt>{m.awarded}</dt><dd>{data.awardedCount}</dd></div>
      <div><dt>{m.already_credited}</dt><dd>{data.alreadyCreditedCount}</dd></div>
      <div><dt>{m.requalified}</dt><dd>{data.requalifiedCount}</dd></div>
      {data.auditRef && <div><dt>{m.audit}</dt><dd>{data.auditRef}</dd></div>}
    </dl>
    <DataTable caption={m.outcome} rows={data.results.items} rowKey={row => row.registrationId}
      empty={<EmptyState title={m.noResults} />} columns={[
        { key: "registration", header: m.registration, cell: row => row.registrationId },
        { key: "participation", header: m.participation, cell: row => row.participationId },
        { key: "outcome", header: m.outcome, cell: row => m[row.creditOutcome] },
      ]} />
    <ParticipationPager page={page} totalPages={data.results.pagination.totalPages} onChange={setPage} locale={locale} />
  </div>;
}
