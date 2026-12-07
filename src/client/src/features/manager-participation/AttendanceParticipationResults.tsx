"use client";

import { useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { isMockDataSource } from "@/libs/service-mode";
import { officialConfirmationMockActivityId } from "@/mocks/db/function7-verification";
import type { components } from "@/types/openapi.gen";
import type { ParticipationLocale } from "../participation-shared/locale";
import { OfficialParticipationList } from "./OfficialParticipationList";
import { AttendanceResource } from "./AttendanceScreen";
import { ParticipationPager } from "./ParticipationPager";
import { attendanceApi, type ParticipationConfirmationResult } from "./attendance-api";
import { attendanceB2 } from "./attendance-b2-messages";

type ProposalRow = components["schemas"]["UC21ProposalRow"];
type Blocker = components["schemas"]["UC21EvidenceBlocker"];

const copy = {
  en: {
    available: "Unconfirmed participation proposal", unavailable: "Participation proposal unavailable",
    noCandidates: "No registered students to evaluate", noPage: "No results on this page", eligible: "Eligible", notEligible: "Not eligible",
    outcome: "Proposed eligibility", previousOnly: "Previously confirmed", counted: "Qualifying sessions attended", change: "Membership change",
    scoringMode: {
      required_numeric_base: "Eligible participation earns the approved base award.",
      participation_only: "This confirmation records participation without awarding base points.",
      outcome_deferred: "This confirmation records participation. Scoring depends on a later approved outcome.",
    },
    blockers: {
      COMPLETION_UNAVAILABLE: "The actual completion time could not be verified.",
      NO_CONFIGURED_SESSIONS: "Configure at least one activity session before generating a proposal.",
      REGISTRATION_EVIDENCE_UNAVAILABLE: "Valid registration and session links are required for every confirmed registration.",
      INCOMPLETE_ATTENDANCE: "Save an attendance list for every configured session.",
      INVALID_THRESHOLD: "The attendance threshold must be a whole number from one through the number of configured sessions.",
      SCORING_CONFIGURATION_REQUIRED: "Confirmation requires the activity’s approved historical scoring policy.",
      AWARD_INTEGRATION_UNAVAILABLE: "Confirmation requires the shared activity award integration.",
      DATA_INTEGRITY_VIOLATION: "Some saved attendance evidence is inconsistent. Review the attendance lists.",
    } satisfies Record<Blocker, string>,
  },
  vi: {
    available: "Đề xuất tham gia chưa xác nhận", unavailable: "Chưa có đề xuất tham gia",
    noCandidates: "Không có sinh viên đăng ký để đánh giá", noPage: "Không có kết quả trên trang này", eligible: "Đủ điều kiện", notEligible: "Không đủ điều kiện",
    outcome: "Điều kiện tham gia đề xuất", previousOnly: "Đã xác nhận trước đây", counted: "Số buổi có mặt hợp lệ", change: "Thay đổi danh sách",
    scoringMode: {
      required_numeric_base: "Sinh vi?n ?? ?i?u ki?n ???c c?p ?i?m c? b?n ?? ph? duy?t.",
      participation_only: "X?c nh?n n?y ghi nh?n tham gia v? kh?ng c?p ?i?m c? b?n.",
      outcome_deferred: "X?c nh?n n?y ghi nh?n tham gia. ?i?m ph? thu?c v?o k?t qu? ???c ph? duy?t sau.",
    },
    blockers: {
      COMPLETION_UNAVAILABLE: "Chưa xác minh được thời điểm hoàn thành thực tế.",
      NO_CONFIGURED_SESSIONS: "Cần thiết lập ít nhất một buổi cho hoạt động để tạo đề xuất.",
      REGISTRATION_EVIDENCE_UNAVAILABLE: "Mỗi đăng ký đã xác nhận phải có thông tin sinh viên và liên kết buổi hợp lệ.",
      INCOMPLETE_ATTENDANCE: "Hãy lưu danh sách điểm danh cho tất cả các buổi đã thiết lập.",
      INVALID_THRESHOLD: "Ngưỡng điểm danh phải là số nguyên từ một đến tổng số buổi đã thiết lập.",
      SCORING_CONFIGURATION_REQUIRED: "Cần chính sách tính điểm đã phê duyệt cho học kỳ tính điểm của hoạt động để xác nhận.",
      AWARD_INTEGRATION_UNAVAILABLE: "Cần tích hợp hệ thống cấp điểm chung của hoạt động để xác nhận.",
      DATA_INTEGRITY_VIOLATION: "Một số dữ liệu điểm danh đã lưu không nhất quán. Hãy kiểm tra lại danh sách điểm danh.",
    } satisfies Record<Blocker, string>,
  },
};

const confirmationCopy = {
  en: { confirm: "Confirm participation", reconfirm: "Reconfirm participation", publish: "Publish official result",
    publishing: "Publishing…", version: "Official version", retry: "Retry the same confirmation",
    uncertain: "The confirmation outcome is uncertain. Retry the same request to recover the result.",
    stale: "The reviewed evidence changed. Review the refreshed proposal before confirming again.",
    failed: "The participation list could not be confirmed. Review the latest prerequisites.",
    pending: "Confirm this complete activity proposal.", late: "The initial verification deadline has passed." },
  vi: { confirm: "Xác nhận tham gia", reconfirm: "Xác nhận lại kết quả tham gia", publish: "Công bố kết quả chính thức",
    publishing: "Đang công bố…", version: "Phiên bản chính thức", retry: "Gửi lại yêu cầu xác nhận",
    uncertain: "Chưa xác định được kết quả xác nhận. Hãy gửi lại cùng yêu cầu để nhận kết quả.",
    stale: "Dữ liệu đã thay đổi. Hãy xem lại đề xuất mới trước khi xác nhận.",
    failed: "Không thể xác nhận danh sách tham gia. Hãy kiểm tra lại các điều kiện.",
    pending: "Xác nhận toàn bộ đề xuất của hoạt động này.", late: "Đã quá hạn xác minh lần đầu." },
};

export function AttendanceParticipationResults({ activityId, locale, latestVersion, onConfirmed }: {
  activityId: string; locale: ParticipationLocale; latestVersion: number | null;
  onConfirmed: (receipt: ParticipationConfirmationResult) => void;
}) {
  const m = attendanceB2[locale];
  const result = copy[locale];
  const confirmation = confirmationCopy[locale];
  const [page, setPage] = useState(1);
  const [intent, setIntent] = useState<Awaited<ReturnType<typeof attendanceApi.proposal>> | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [problem, setProblem] = useState("");
  const inFlight = useRef(false);
  const resource = useAsyncResource(() => attendanceApi.proposal(activityId, page), [activityId, page]);
  const proposal = resource.data?.data;
  const sourceAllowsConfirmation = isMockDataSource() ? activityId === officialConfirmationMockActivityId : true;
  const canConfirm = Boolean(sourceAllowsConfirmation && proposal?.canConfirm && resource.data?.etag);
  const verb = proposal?.activity.latestVersion ? confirmation.reconfirm : confirmation.confirm;

  async function submit() {
    if (!intent || inFlight.current) return;
    if (!uncertain && (!canConfirm || resource.data?.etag !== intent.etag)) {
      setIntent(null);
      setProblem(confirmation.stale);
      resource.retry();
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    try {
      const receipt = await attendanceApi.confirmParticipation(activityId, intent.etag);
      setIntent(null);
      setUncertain(false);
      onConfirmed(receipt);
      resource.retry();
    } catch (error) {
      if (!isApiError(error) || error.status >= 500) {
        setUncertain(true);
      } else {
        setUncertain(false);
        setIntent(null);
        setProblem(error.status === 412 ? confirmation.stale : confirmation.failed);
        resource.retry();
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }
  const columns: Column<ProposalRow>[] = [
    { key: "number", header: m.number, cell: row => row.student.studentNumber },
    { key: "name", header: m.name, cell: row => row.student.studentName },
    { key: "count", header: result.counted, cell: row => row.proposedAttendedCount ?? m.unavailable },
    { key: "outcome", header: result.outcome, cell: row => {
      if (row.proposedAttendedCount === null) return result.previousOnly;
      const eligible = row.difference === "added" || (row.difference === "unchanged" && row.confirmedAttendedCount !== null);
      return <Badge tone={eligible ? "success" : "neutral"}>{eligible ? result.eligible : result.notEligible}</Badge>;
    } },
    { key: "change", header: result.change, cell: row => row.difference === "unchanged" && row.confirmedAttendedCount === null ? "—" : m[row.difference] },
  ];

  return <section aria-label={m.results}><SurfaceCard className="space-y-4 p-5">
    <h2 className="text-xl font-semibold text-heading">{m.results}</h2>
    <OfficialParticipationList activityId={activityId} locale={locale} hasOfficialVersion={Boolean(latestVersion || proposal?.activity.latestVersion)} />
    {!canConfirm && <p className="text-sm text-text-muted">{m.resultsUnavailable}</p>}
    {problem && <Alert variant="error">{problem}</Alert>}
    <AttendanceResource resource={resource} copy={m}>
      {proposal && <>
        <Badge tone={proposal.activity.resultState === "verified" ? "success" : "neutral"}>{m[proposal.activity.resultState]}</Badge>
        {proposal.activity.latestVersion && <p className="text-sm">{confirmation.version} {proposal.activity.latestVersion}</p>}
        <h3 className="font-semibold text-heading">{proposal.hasProposal ? result.available : result.unavailable}</h3>
        {proposal.scoringMode && <p className="text-sm text-text-muted">{result.scoringMode[proposal.scoringMode]}</p>}
        {proposal.blockers.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm text-text-muted">
          {proposal.blockers.map(blocker => <li key={blocker}>{result.blockers[blocker]}</li>)}
        </ul>}
        {proposal.hasProposal && <>
          <p className="text-sm font-medium">{result.eligible} · {proposal.participantCount}</p>
          {proposal.items.length ? <DataTable caption={result.available} rows={proposal.items} columns={columns} rowKey={row => row.student.studentNumber} /> :
            <EmptyState title={proposal.pagination.totalItems === 0 ? result.noCandidates : result.noPage} />}
          <ParticipationPager page={proposal.pagination.page} totalPages={Math.max(proposal.pagination.totalPages, page)}
            onChange={setPage} locale={locale} />
        </>}
        <Button type="button" variant="activity" disabled={!canConfirm || submitting} onClick={() => {
          setIntent(resource.data); setProblem(""); setUncertain(false);
        }}>{verb}</Button>
      </>}
    </AttendanceResource>
    <ConfirmDialog open={Boolean(intent)} title={intent?.data.activity.latestVersion ? confirmation.reconfirm : confirmation.confirm}
      confirmLabel={submitting ? confirmation.publishing : uncertain ? confirmation.retry : confirmation.publish}
      confirmDisabled={submitting} cancelLabel={m.stay} onConfirm={submit}
      onCancel={() => { if (!inFlight.current) { setIntent(null); setUncertain(false); } }}>
      <p>{confirmation.pending}</p>
      {intent && <p>{result.eligible} · {intent.data.participantCount} · {m.added} {intent.data.addedCount} · {m.removed} {intent.data.removedCount}</p>}
      {intent?.data.activity.initialOverdue && <p>{confirmation.late}</p>}
      {uncertain && <Alert variant="warning">{confirmation.uncertain}</Alert>}
    </ConfirmDialog>
  </SurfaceCard></section>;
}
