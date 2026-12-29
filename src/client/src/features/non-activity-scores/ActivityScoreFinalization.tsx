"use client";

import { useRef, useState } from "react";
import { nonActivityScoreApi as api, type ActivityFinalization } from "./non-activity-score-api";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

const copy = {
  en: {
    action:"Finalize activity scores", cancel:"Cancel", reload:"Reload outcomes", loading:"Loading outcomes…",
    irreversible:"Finalization is irreversible in this version. Confirm that you reviewed all material scoring outcomes for this activity.",
    noAward:"I confirm no award is due for each student marked No award to confirm.",
    closed:"Activity scores are finalized.", notRequired:"This activity has no scoring outcomes that require finalization.",
    error:"Activity scores could not be finalized. Reload the outcomes and check whether feedback, Requests or scoring reviews remain open.",
    reviewed_award:"Reviewed award", requires_no_award_confirmation:"No award to confirm",
    feedback_pending:"Feedback pending", request_pending:"Request pending", outcome_unavailable:"Outcome unavailable",
  },
  vi: {
    action:"Chốt điểm hoạt động", cancel:"Hủy", reload:"Tải lại kết quả", loading:"Đang tải kết quả…",
    irreversible:"Không thể hoàn tác sau khi chốt điểm trong phiên bản này. Hãy xác nhận đã rà soát toàn bộ kết quả tính điểm của hoạt động.",
    noAward:"Tôi xác nhận không có điểm cần cấp cho từng sinh viên được đánh dấu Cần xác nhận không có điểm.",
    closed:"Đã chốt điểm hoạt động.", notRequired:"Hoạt động này không có kết quả tính điểm cần chốt.",
    error:"Chưa thể chốt điểm. Hãy tải lại kết quả và kiểm tra thời hạn phản hồi, yêu cầu và kết quả rà soát điểm.",
    reviewed_award:"Đã rà soát điểm", requires_no_award_confirmation:"Cần xác nhận không có điểm",
    feedback_pending:"Đang chờ phản hồi", request_pending:"Yêu cầu chưa được xử lý", outcome_unavailable:"Chưa có kết quả hợp lệ",
  },
};

export function ActivityScoreFinalization({ activityId, locale }: { activityId:string; locale:"en"|"vi" }) {
  const m = copy[locale];
  const [open,setOpen] = useState(false);
  const [review,setReview] = useState<ActivityFinalization>();
  const [pending,setPending] = useState(false);
  const [failed,setFailed] = useState(false);
  const [ack,setAck] = useState(false);
  const busy = useRef(false);
  const noAward = review?.subjects?.filter(row => row.status === "requires_no_award_confirmation").map(row => row.studentId) ?? [];

  async function run(work: () => Promise<ActivityFinalization>) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setFailed(false);
    try { setReview(await work()); }
    catch { setFailed(true); }
    finally { busy.current = false; setPending(false); }
  }
  function load() {
    setOpen(true);
    setAck(false);
    setReview(undefined);
    void run(() => api.activityFinalization(activityId));
  }
  if (review?.status === "closed") return <Alert variant="success">{m.closed}</Alert>;
  return <>
    <Button type="button" variant="secondary" onClick={load}>{m.action}</Button>
    <ConfirmDialog open={open} title={m.action} cancelLabel={m.cancel} confirmLabel={m.action}
      confirmDisabled={pending || failed || review?.status !== "ready" || (noAward.length > 0 && !ack)}
      onCancel={() => { if (!busy.current) setOpen(false); }}
      onConfirm={() => {
        const token = review?.reviewToken;
        if (token) void run(() => api.finalizeActivity(activityId,token,noAward));
      }}>
      <p>{m.irreversible}</p>
      {pending && <p role="status">{m.loading}</p>}
      {failed && <><Alert variant="error">{m.error}</Alert><Button type="button" variant="secondary" onClick={load}>{m.reload}</Button></>}
      {review?.status === "not_required" && <p>{m.notRequired}</p>}
      {!!review?.subjects?.length && <ul className="max-h-64 overflow-y-auto">
        {review.subjects.map(row => <li key={row.studentId}>{row.studentId} · {m[row.status]}</li>)}
      </ul>}
      {review?.status === "ready" && noAward.length > 0 &&
        <label className="flex items-start gap-2"><input type="checkbox" checked={ack} onChange={event => setAck(event.target.checked)} />{m.noAward}</label>}
    </ConfirmDialog>
  </>;
}
