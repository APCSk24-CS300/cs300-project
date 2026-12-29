"use client";

import en from "@/messages/en.json";
import vi from "@/messages/vi.json";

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
import { ActivityScoringPublication } from "./ActivityScoringPublication";
import { NonActivityTrainingScoresView } from "../non-activity-scores/NonActivityTrainingScoresView";
import { evidenceMessages } from "../non-activity-scores/messages";
import { AttendanceResource } from "./AttendanceScreen";
import { ParticipationPager } from "./ParticipationPager";
import { attendanceApi, type ParticipationConfirmationResult } from "./attendance-api";
import { attendanceB2 } from "./attendance-b2-messages";

type ProposalRow = Awaited<ReturnType<typeof attendanceApi.proposal>>["data"]["items"][number];
type Blocker = components["schemas"]["UC21EvidenceBlocker"];

const copy = {
  en: { ...en.participationProposal, blockers: en.participationProposal.blockers satisfies Record<Blocker, string> },
  vi: { ...vi.participationProposal, blockers: vi.participationProposal.blockers satisfies Record<Blocker, string> },
};

const confirmationCopy = {
  en: en.participationConfirmation,
  vi: vi.participationConfirmation,
};

export function AttendanceParticipationResults({ activityId, locale, latestVersion, onConfirmed }: {
  activityId: string; locale: ParticipationLocale; latestVersion: number | null;
  onConfirmed: (receipt: ParticipationConfirmationResult) => void;
}) {
  const m = attendanceB2[locale];
  const result = copy[locale];
  const confirmation = confirmationCopy[locale];
  const [page, setPage] = useState(1);
  const [showProof,setShowProof] = useState(false);
  const [proofStudent,setProofStudent]=useState<string>();
  const [intent, setIntent] = useState<Awaited<ReturnType<typeof attendanceApi.proposal>> | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [problem, setProblem] = useState<"" | "stale" | "failed">("");
  const inFlight = useRef(false);
  const resource = useAsyncResource(() => attendanceApi.proposal(activityId, page), [activityId, page]);
  const proposal = resource.data?.data;
  const sourceAllowsConfirmation = isMockDataSource() ? activityId === officialConfirmationMockActivityId : true;
  const canConfirm = Boolean(sourceAllowsConfirmation && proposal?.canConfirm && resource.data?.etag);
  const verb = proposal?.activity.latestVersion ? confirmation.reconfirm : confirmation.confirm;
  const proof = evidenceMessages[locale];

  function refreshAfterScoringChange() {
    setIntent(null);
    setUncertain(false);
    resource.retry();
  }

  async function submit() {
    if (!intent || inFlight.current) return;
    if (!uncertain && (!canConfirm || resource.data?.etag !== intent.etag)) {
      setIntent(null);
      setProblem("stale");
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
        setProblem(error.status === 412 ? "stale" : "failed");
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
  if (proposal?.ruleBoundScoring && proposal.scoringMode === "required_numeric_base") {
    columns.push({ key:"score",header:proof.points,cell:row=><div className="space-y-1"><div>{!row.score ? m.unavailable : row.score.state === "effective" ? row.score.points :
      row.score.state === "held" ? proposal.officialBaseConfirmation ? (locale==="vi" ? "Chưa thể tính điểm" : "Score pending") : proof.held : row.score.state === "not_applicable" ? proof.notApplicable : proposal.officialBaseConfirmation ? (locale==="vi" ? "Không cộng điểm" : "No points") : proof.deniedFacts}</div>
      {row.score?.state==="held"&&!proposal.officialBaseConfirmation&&<Button type="button" variant="secondary" className="!rounded-md" onClick={()=>{setProofStudent(row.student.studentNumber);setShowProof(true);}}>{locale==="vi"?"Xác minh":"Verify"}</Button>}</div> });
  }

  return <section aria-label={m.results}><SurfaceCard className="space-y-5 !rounded-xl border border-divider p-5 sm:p-6">
    <div className="border-b border-divider pb-4">
      <h2 className="text-xl font-semibold text-heading">{m.results}</h2>
    </div>
    <OfficialParticipationList activityId={activityId} locale={locale} hasOfficialVersion={Boolean(latestVersion || proposal?.activity.latestVersion)} />
    <ActivityScoringPublication activityId={activityId} locale={locale} onRefreshProposal={refreshAfterScoringChange} />
    {!canConfirm && <p className="text-sm text-text-muted">{m.resultsUnavailable}</p>}
    {problem && <Alert variant="error">{confirmation[problem]}</Alert>}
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
        <div className="flex flex-wrap items-center gap-3 border-t border-divider pt-4">
        <Button type="button" className="!rounded-md" variant="primary" disabled={!canConfirm || submitting} onClick={() => {
          setIntent(resource.data); setProblem(""); setUncertain(false);
        }}>{verb}</Button>
        {proposal.ruleBoundScoring && !proposal.officialBaseConfirmation && proposal.scoringMode === "required_numeric_base" && <>
          <Button type="button" className="!rounded-md" variant="outline" aria-expanded={showProof} onClick={()=>{setProofStudent(undefined);setShowProof(!showProof);}}>{locale === "vi" ? "Xác minh điều kiện điểm tham gia" : "Verify participation score conditions"}</Button>
        </>}
        </div>
        {showProof && proposal.ruleBoundScoring && !proposal.officialBaseConfirmation && proposal.scoringMode === "required_numeric_base" &&
          <NonActivityTrainingScoresView key={proofStudent??"all"} activityId={activityId} baseActivity baseStudentNumber={proofStudent} language={locale} onRecorded={resource.retry}/>}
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
