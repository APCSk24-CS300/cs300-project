"use client";

import { useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { saveDownloadedFile } from "@/libs/downloadFile";
import { participationInstant, type ParticipationLocale } from "../participation-shared/locale";
import { attendanceApi, type OfficialParticipationVersion } from "./attendance-api";
import { attendanceB2 } from "./attendance-b2-messages";
import { AttendanceResource } from "./AttendanceScreen";
import { ParticipationPager } from "./ParticipationPager";

const copy = {
  en: {
    view: "View Participation List", title: "Official Participation List", noVersion: "No confirmed Participation List yet.",
    close: "Close", history: "Version history", version: "Version", latest: "Latest confirmed version", historical: "Historical version",
    returnLatest: "Return to latest", refresh: "Refresh versions", confirmedAt: "Confirmed at", confirmedBy: "Confirmed by",
    count: "Confirmed participants", attended: "Confirmed sessions attended", empty: "This confirmed version has no participants.",
    search: "Filter this page", scope: "Filters only the students on this page by student number or name.",
    noneMatched: "No matching students on this page.", emptyPage: "No participants on this page.",
    unavailable: "This official version is unavailable or outside your access.",
    load: "Loading official participation…", failure: "The official participation data could not be loaded.",
    forbidden: "You do not have access to these official participation results.",
    export: "Export latest confirmed version (PDF)", preparing: "Preparing PDF…", saved: "PDF download started.",
    exportFailure: "The PDF could not be downloaded.",
  },
  vi: {
    view: "Xem danh sách tham gia", title: "Danh sách tham gia chính thức", noVersion: "Chưa có danh sách tham gia được xác nhận.",
    close: "Đóng", history: "Lịch sử phiên bản", version: "Phiên bản", latest: "Phiên bản xác nhận mới nhất", historical: "Phiên bản lịch sử",
    returnLatest: "Về phiên bản mới nhất", refresh: "Làm mới phiên bản", confirmedAt: "Thời điểm xác nhận", confirmedBy: "Người xác nhận",
    count: "Số người tham gia đã xác nhận", attended: "Số buổi có mặt đã xác nhận", empty: "Phiên bản đã xác nhận này không có người tham gia.",
    search: "Lọc trên trang này", scope: "Chỉ lọc sinh viên trên trang này theo mã sinh viên hoặc họ tên.",
    noneMatched: "Không tìm thấy sinh viên phù hợp trên trang này.", emptyPage: "Trang này không có người tham gia.",
    unavailable: "Phiên bản chính thức này không khả dụng hoặc nằm ngoài quyền truy cập của bạn.",
    load: "Đang tải kết quả tham gia chính thức…", failure: "Không thể tải dữ liệu tham gia chính thức.",
    forbidden: "Bạn không có quyền truy cập kết quả tham gia chính thức này.",
    export: "Xuất phiên bản xác nhận mới nhất (PDF)", preparing: "Đang chuẩn bị PDF…", saved: "Đã bắt đầu tải tệp PDF.",
    exportFailure: "Không thể tải tệp PDF.",
  },
};

type Props = { activityId: string; locale: ParticipationLocale };
type Participant = OfficialParticipationVersion["items"][number];

function readCopy(locale: ParticipationLocale) {
  const { load, failure, forbidden, unavailable } = copy[locale];
  return { ...attendanceB2[locale], load, failure, forbidden, missingRecord: unavailable };
}

function LatestExport({ activityId, locale }: Props) {
  const m = copy[locale];
  const shared = readCopy(locale);
  const inFlight = useRef(false);
  const [state, setState] = useState<"idle" | "pending" | "success" | "failed" | "missing" | "denied" | "signIn">("idle");

  async function download() {
    if (inFlight.current) return;
    inFlight.current = true;
    setState("pending");
    try {
      const file = await attendanceApi.exportLatest(activityId, locale);
      if (file.data.type !== "application/pdf" || !file.data.size) throw new Error("PDF response unavailable");
      saveDownloadedFile(file, "participation-list.pdf");
      setState("success");
    } catch (error) {
      const status = isApiError(error) ? error.status : undefined;
      if (status === 401) setState("signIn");
      else if (status === 403 || status === 404) setState("denied");
      else if (status === 409) setState("missing");
      else setState("failed");
    } finally {
      inFlight.current = false;
    }
  }

  return <div className="space-y-2">
    <Button type="button" variant="outline" size="sm" className="max-w-full whitespace-normal" onClick={() => void download()} isLoading={state === "pending"}>
      {state === "pending" ? m.preparing : m.export}
    </Button>
    {state === "success" && <p role="status" className="text-sm text-success">{m.saved}</p>}
    {state === "signIn" && <Alert variant="error">{shared.signIn}</Alert>}
    {state === "denied" && <Alert variant="error">{m.forbidden}</Alert>}
    {state === "missing" && <Alert variant="error">{m.noVersion}</Alert>}
    {state === "failed" && <Alert variant="error">
      {m.exportFailure}{" "}<button type="button" className="font-semibold underline" onClick={() => void download()}>{shared.retry}</button>
    </Alert>}
  </div>;
}

function VersionDetails({ activityId, locale, version, latest }: Props & { version: number; latest: number | undefined }) {
  const m = copy[locale];
  const shared = readCopy(locale);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const resource = useAsyncResource(() => attendanceApi.version(activityId, version, page), [activityId, version, page]);
  const selected = resource.data;
  const needle = query.trim().normalize("NFC").toLocaleLowerCase(locale);
  const rows = selected?.items.filter(({ student }) => `${student.studentNumber} ${student.studentName}`
    .normalize("NFC").toLocaleLowerCase(locale).includes(needle)) ?? [];
  const columns: Column<Participant>[] = [
    { key: "number", header: shared.number, cell: ({ student }) => student.studentNumber },
    { key: "name", header: shared.name, cell: ({ student }) => student.studentName },
    { key: "attendance", header: m.attended, cell: row => row.attendedCount },
  ];

  return <AttendanceResource resource={resource} copy={shared}>
    {selected && <section className="space-y-4" aria-label={`${m.version} ${selected.summary.version}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="break-words font-semibold text-heading">{selected.title} · {m.version} {selected.summary.version}</h3>
        {latest !== undefined && <Badge tone={latest === version ? "success" : "neutral"}>
          {latest === version ? m.latest : m.historical}
        </Badge>}
      </div>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-text-muted">{m.confirmedAt}</dt><dd><time dateTime={selected.summary.confirmedAt}>
          {participationInstant(selected.summary.confirmedAt, locale)}</time></dd></div>
        <div><dt className="text-text-muted">{m.confirmedBy}</dt><dd className="break-words">
          {selected.summary.confirmedByName || selected.summary.confirmedByUserId || shared.unavailable}</dd></div>
        <div><dt className="text-text-muted">{m.count}</dt><dd>{selected.summary.participantCount}</dd></div>
      </dl>
      {selected.summary.participantCount === 0 ? <EmptyState title={m.empty} /> : <>
        <FormField label={m.search} hint={m.scope} hideRequirementBadge>
          <TextInput type="search" value={query} onChange={event => setQuery(event.target.value)} />
        </FormField>
        <DataTable caption={m.count} density="compact" rows={rows} columns={columns}
          rowKey={row => row.student.registrationId} empty={<EmptyState title={selected.items.length ? m.noneMatched : m.emptyPage} />} />
        <div role="group" aria-label={m.count}>
          <ParticipationPager page={selected.pagination.page} totalPages={selected.pagination.totalPages} onChange={setPage} locale={locale} />
        </div>
      </>}
    </section>}
  </AttendanceResource>;
}

function VersionHistory({ activityId, locale }: Props) {
  const m = copy[locale];
  const shared = readCopy(locale);
  const [historyPage, setHistoryPage] = useState(1);
  const [pinned, setPinned] = useState<number | null>(null);
  const first = useAsyncResource(() => attendanceApi.versions(activityId, 1), [activityId]);
  const other = useAsyncResource(() => attendanceApi.versions(activityId, historyPage), [activityId, historyPage], historyPage > 1);
  const denied = (error: unknown) => isApiError(error) && [401, 403, 404].includes(error.status);
  const history = historyPage === 1 || denied(first.error) ? first : other;
  const latest = first.data?.items[0]?.version;
  const selected = pinned ?? latest;
  const versionLabel = (version: number) => `${m.version} ${version}${version === latest ? ` · ${m.latest}` : ""}`;
  const options = history.data?.items.map(row => ({ value: String(row.version), label: versionLabel(row.version) })) ?? [];
  if (selected !== undefined && !options.some(option => option.value === String(selected))) {
    options.unshift({ value: String(selected), label: versionLabel(selected) });
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2">
      <Button variant="activity" size="sm" onClick={() => { first.retry(); if (historyPage > 1) other.retry(); }}>{m.refresh}</Button>
      {pinned !== null && pinned !== latest && <Button variant="ghost" size="sm" onClick={() => {
        setPinned(null); setHistoryPage(1);
      }}>{m.returnLatest}</Button>}
    </div>
    {latest !== undefined && !denied(history.error) && <LatestExport activityId={activityId} locale={locale} />}
    <AttendanceResource resource={history} copy={shared}>
      {history.data && (options.length === 0 ? <EmptyState title={m.noVersion} /> : <>
        <FormField label={m.history} hideRequirementBadge>
          <Select value={String(selected ?? "")} options={options} onChange={event => {
            const version = Number(event.currentTarget.value);
            setPinned(version === latest ? null : version);
          }} />
        </FormField>
        <div role="group" aria-label={m.history}>
          <ParticipationPager page={history.data.pagination.page} totalPages={history.data.pagination.totalPages} onChange={setHistoryPage} locale={locale} />
        </div>
      </>)}
    </AttendanceResource>
    {selected !== undefined && !denied(history.error) &&
      <VersionDetails key={selected} activityId={activityId} locale={locale} version={selected} latest={latest} />}
  </div>;
}

export function OfficialParticipationList({ activityId, locale, hasOfficialVersion }: Props & { hasOfficialVersion: boolean }) {
  const m = copy[locale];
  const [open, setOpen] = useState(false);
  return <>
    {hasOfficialVersion ? <Button type="button" variant="activity" onClick={() => setOpen(true)}>{m.view}</Button> :
      <p className="text-sm text-text-muted">{m.noVersion}</p>}
    <Dialog open={open} title={m.title} onClose={() => setOpen(false)} className="max-h-[90vh] overflow-y-auto sm:w-[min(92vw,52rem)]">
      <VersionHistory activityId={activityId} locale={locale} />
      <div className="mt-5 flex justify-end"><Button variant="ghost" onClick={() => setOpen(false)}>{m.close}</Button></div>
    </Dialog>
  </>;
}
