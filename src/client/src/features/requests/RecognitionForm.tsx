"use client";

import { type PolicyDisplayText } from "@/features/participation-shared/policy-display";
import { msg } from "@/i18n/message";
import { useLocale } from "next-intl";
import { parseLocale } from "@/i18n/config";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { RequestLayout, RequestResourceNotice, requestsHref } from "./RequestLayout";
import { CriterionSelect } from "./CriterionSelect";
import { criterionOption, criterionText } from "../participation-shared/criterion-options";
import { EvidenceFileInput } from "./EvidenceFileInput";
import { semesterLabel } from "../participation-shared/semester-label";
import { requestsApi, type FilingDraft, type RequestReceipt, type RequestSchemas } from "./requests-api";
import { requestMessages, requestStatus } from "./messages";
import { appealSubjectLabel, workflowCopy } from "./workflow-copy";
import { participationInstant } from "@/features/participation-shared/locale";

type SelectedFile = { file: File; key: string; handle?: string; error?: "invalidFile" | "staleFile" | "error" };
type Confirmation = { input: FilingDraft; key: string; semester: string; category: string; subject: string; ruleLabel?: string; ruleDisplay?: PolicyDisplayText; appealSubject?: RequestSchemas["PolicySubjectOption"] };
const maxFile = 10 * 1024 * 1024;
const emptyFields = { subject: "", description: "", categoryCode: "", ruleKey: "" };

export function RecognitionForm({ kind = "external_recognition", initialSemesterId = "" }: { kind?: FilingDraft["type"]; initialSemesterId?: string }) {
  const locale = parseLocale(useLocale());
  const m = requestMessages[locale];
  const d = workflowCopy[locale];
  const isRecognition = kind === "external_recognition";
  const isActivity = kind === "activity_score_appeal";
  const [semesterId,setSemesterId] = useState(initialSemesterId);
  const [selected,setSelected] = useState("");
  const [claim,setClaim] = useState<"missing"|"incorrect"|"revoke">("missing");
  const [draftKey, setDraftKey] = useState("");
  const [fields, setFields] = useState(emptyFields);
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [serverProblems, setServerProblems] = useState<Record<string, string>>({});
  const fieldProblem = (field: string) => problems[field] ?? (serverProblems[field] ?
    locale === "en" ? serverProblems[field] : field === "subject" ? msg("requests.invalidSubject") : msg("requests.invalid") : undefined);
  const [notice, setNotice] = useState<keyof typeof m>();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [busy, setBusy] = useState<"uploading" | "submitting" | null>(null);
  const [saved, setSaved] = useState<RequestReceipt | null>(null);
  const active = useRef(false);

  const catalogue = useAsyncResource(() => kind === "external_recognition" ? requestsApi.options() : requestsApi.appealOptions(kind), [kind]);
  const subjects = useAsyncResource(() => requestsApi.appealOptions("non_activity_score_appeal",{semesterId}),[semesterId],!isRecognition && !isActivity && !!semesterId);
  const selection = isRecognition ? fields.categoryCode : selected;
  const scoped = useAsyncResource(() => kind === "external_recognition" ? requestsApi.options(selection) :
    requestsApi.appealOptions(kind,isActivity ? {activityId:selection} : {semesterId,policySubjectRef:selection}),
  [kind,selection,semesterId],Boolean(selection));
  const options = selection ? scoped.data : catalogue.data;
  const categories = catalogue.data?.categories ?? [];
  const ruleChoices = options?.ruleChoices ?? [];
  const record = options?.selectedRecord;
  const activity = options?.activities?.find(item => item.activity.id === selected);
  const selectedSubject = options?.policySubjects?.find(item => item.subjectRef === selected);
  const supportedClaim = isRecognition || isActivity || (record?.state === "missing" ? claim === "missing" :
    record?.state === "recorded" && claim !== "missing");

  function reset() {
    setDraftKey("");
    setFields(emptyFields);
    setSemesterId(initialSemesterId);
    setSelected("");
    setClaim("missing");
    setFiles([]);
    setProblems({});
    setServerProblems({});
    setNotice(undefined);
    setConfirmation(null);
    setSaved(null);
    setUncertain(false);
    catalogue.retry();
  }

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current || !options?.contextToken || !supportedClaim) return;
    const errors: Record<string, string> = {};
    if (isRecognition && !fields.subject.trim()) errors.subject = msg("requests.required");
    if (!fields.description.trim()) errors.description = msg("requests.required");
    if (isRecognition && !fields.categoryCode) errors.categoryCode = msg("requests.required");
    if (files.length === 0) errors.uploadHandles = msg("requests.noFile");
    setProblems(errors);
    setServerProblems({});
    setNotice(undefined);
    if (Object.keys(errors).length > 0) return;

    const draft = draftKey || crypto.randomUUID();
    setDraftKey(draft);
    active.current = true;
    setBusy("uploading");
    try {
      const handles: string[] = [];
      for (const item of files) {
        if (item.handle) { handles.push(item.handle); continue; }
        if (!item.file.size || item.file.size > maxFile || !/\.(pdf|jpe?g|png)$/i.test(item.file.name)) {
          setFiles(previous => previous.map(file => file.key === item.key ? { ...file, error: "invalidFile" } : file));
          continue;
        }
        try {
          const stage = await requestsApi.stage(draft, item.file, item.key);
          if (stage.currentState !== "staged") {
            setFiles(previous => previous.map(file => file.key === item.key
              ? { ...file, key: crypto.randomUUID(), error: "staleFile" } : file));
            continue;
          }
          handles.push(stage.original.handle);
          setFiles(previous => previous.map(file => file.key === item.key
            ? { ...file, handle: stage.original.handle, error: undefined } : file));
        } catch (error) {
          const invalid = isApiError(error) && [413, 415, 422].includes(error.status);
          setFiles(previous => previous.map(file => file.key === item.key
            ? { ...file, error: invalid ? "invalidFile" : "error" } : file));
        }
      }
      if (handles.length !== files.length) return;
      const rule = ruleChoices.find(option => option.rule.ruleKey === fields.ruleKey);
      const base = { draftKey:draft,contextToken:options.contextToken,uploadHandles:handles,description:fields.description.trim() };
      const input: FilingDraft = kind === "external_recognition" ? { ...base,type:kind,subject:fields.subject.trim(),
        categoryCode:fields.categoryCode,...(rule ? {proposedRule:rule.rule} : {}) } : kind === "activity_score_appeal" ?
        { ...base,type:kind,activityId:selected } : { ...base,type:kind,semesterId,policySubjectRef:selected,claim,
          ...(claim !== "missing" && record?.state === "recorded" ? { disputedResultRef:record.ref } : {}) };
      setConfirmation({ input, key:crypto.randomUUID(), semester:options.semesters?.find(item => item.id === (activity?.semesterId ?? semesterId))?.label ??
        (activity?.semesterId || semesterId || (options.semesters?.length === 1 ? options.semesters[0].label : m.unavailable)), subject:isRecognition ? fields.subject.trim() : activity?.activity.label ?? selectedSubject?.label ?? selected,
        category:categories.find(category => category.id === fields.categoryCode)?.label ?? fields.categoryCode,
        ruleLabel:rule?.label, ruleDisplay:rule?.display, appealSubject:isRecognition ? undefined : selectedSubject });
    } finally {
      active.current = false;
      setBusy(null);
    }
  }

  async function confirm() {
    if (!confirmation || active.current) return;
    active.current = true;
    setBusy("submitting");
    setNotice(undefined);
    try {
      setSaved(await requestsApi.submit(confirmation.input, confirmation.key));
      setConfirmation(null);
      setUncertain(false);
    } catch (error) {
      const status = isApiError(error) ? error.status : 0;
      if (status === 0 || status >= 500) {
        setUncertain(true);
        setNotice("uncertain");
      } else {
        setUncertain(false);
        setConfirmation(null);
        if (status === 412) {
          setNotice("contextChanged");
          setFields(previous => ({ ...previous, ruleKey: "" }));
          catalogue.retry();
          scoped.retry();
        } else if (status === 409 && !isRecognition) {
          setNotice("contextChanged");
          scoped.retry();
        } else if (status === 410) {
          setFiles(previous => previous.map(file => ({ ...file, key: crypto.randomUUID(), handle: undefined, error: "staleFile" })));
          setNotice("staleFile");
        } else if (status === 401 || status === 403) {
          setNotice("denied");
        } else if (isApiError(error) && status === 422) {
          setServerProblems(error.fieldErrors);
          setNotice("invalid");
        } else setNotice("error");
      }
    } finally {
      active.current = false;
      setBusy(null);
    }
  }

  return <RequestLayout title={isRecognition ? m.title : isActivity ? d.activity : d.nonActivity} locale={locale} back>
    {!saved && !confirmation && !busy && <nav aria-label={d.type} className="flex flex-wrap items-end gap-1 border-b border-divider">
      {([["external_recognition",d.recognition],["activity_score_appeal",d.activity],["non_activity_score_appeal",d.nonActivity]] as const)
        .map(([type,label]) => <Link key={type} aria-current={type === kind ? "page" : undefined} className={`-mb-px rounded-t-md border px-3 py-2 text-sm ${type === kind ? "border-divider border-b-surface bg-surface font-semibold text-primary" : "border-transparent text-text-muted hover:text-primary"}`}
          href={`${requestsHref("/new")}?${new URLSearchParams({type,...(initialSemesterId ? {semesterId:initialSemesterId} : {})})}`}>{label}</Link>)}
    </nav>}
    {saved ? <div className="space-y-4">
      <Alert variant="success" title={m.saved}>{saved.original.requestId} · {requestStatus[locale][saved.current.status]}</Alert>
      <div className="flex flex-wrap gap-3">
        <Button href={requestsHref(`/${saved.original.requestId}`)}>{m.receipt}</Button>
        <Button type="button" variant="outline" onClick={reset}>{m.newAnother}</Button>
      </div>
    </div> : <>
      {isRecognition && <p className="text-text-muted">{m.introduction}</p>}
      <RequestResourceNotice resource={catalogue} locale={locale} />
      {catalogue.status === "success" && (isRecognition ? !categories.length : catalogue.data?.availability === "empty") &&
        <Alert variant="warning">{isRecognition ? m.noCategories : m.unavailable}</Alert>}
      <form noValidate onSubmit={review} className="space-y-5 rounded-card border border-divider bg-surface p-4 sm:p-6">
        <fieldset disabled={!!busy || !!confirmation} className="space-y-5">
          {isRecognition && <FormField label={m.subject} required hideRequirementBadge error={fieldProblem("subject")}>
            <TextInput value={fields.subject} maxLength={512} onChange={event => setFields({ ...fields, subject: event.target.value })} />
          </FormField>}
          {isActivity && <FormField label={d.chooseActivity} required hideRequirementBadge>
            <Select value={selected} onChange={event => setSelected(event.target.value)} options={[
              {value:"",label:d.select},...(catalogue.data?.activities ?? []).filter(item => !initialSemesterId || item.semesterId === initialSemesterId).map(item => ({value:item.activity.id,label:item.activity.label}))]} />
          </FormField>}
          {!isRecognition && !isActivity && <>
            <FormField label={d.chooseTerm} required hideRequirementBadge>
              <Select value={semesterId} onChange={event => {setSemesterId(event.target.value);setSelected("");setClaim("missing");}}
                options={[{value:"",label:d.select},...(catalogue.data?.semesters ?? []).map(item => ({value:item.id,label:semesterLabel(item.label,locale)}))]} />
            </FormField>
            {!!semesterId && <RequestResourceNotice resource={subjects} locale={locale} />}
            {!!semesterId && <FormField label={d.subject} required hideRequirementBadge>
              <CriterionSelect value={selected} onValueChange={value => {setSelected(value);setClaim("missing");}}
                options={[{value:"",label:d.select},...(subjects.data?.policySubjects ?? []).map(item => criterionOption(locale,item.subjectRef,item,item.label,item.criterionCode??item.subjectRef,appealSubjectLabel(locale,item,item.label)))]} />
            </FormField>}
            {record?.state === "recorded" && <FormField label={d.claim} required hideRequirementBadge>
              <Select value={claim === "missing" ? "" : claim} onChange={event => setClaim(event.target.value === "revoke" ? "revoke" :
                event.target.value === "incorrect" ? "incorrect" : "missing")}
                options={[{value:"",label:d.select},{value:"incorrect",label:d.incorrect},{value:"revoke",label:d.revoke}]} />
            </FormField>}
            {record && <p className="text-sm">{d[record.state]}{record.state === "recorded" && record.effectivePoints !== undefined && ` · ${record.effectivePoints}`}</p>}
            {record?.state === "revoked" && <Alert variant="warning">{d.noClaim}</Alert>}
          </>}
          <FormField label={m.description} required hideRequirementBadge error={fieldProblem("description")} hint={m.descriptionHint}>
            <textarea rows={4} value={fields.description} maxLength={16000}
              className="w-full rounded-lg border border-border bg-surface p-3 focus-visible:outline-2 focus-visible:outline-primary"
              onChange={event => setFields({ ...fields, description: event.target.value })} />
          </FormField>
          {isRecognition && <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={m.category} required hideRequirementBadge error={fieldProblem("categoryCode")}>
              <Select value={fields.categoryCode} onChange={event => setFields({ ...fields, categoryCode: event.target.value, ruleKey: "" })}
                options={[{ value: "", label: m.selectCategory }, ...categories.map(item => ({ value: item.id, label: item.label }))]} />
            </FormField>
            <FormField label={m.rule} hideRequirementBadge error={fieldProblem("proposedRule")}>
              <CriterionSelect disabled={!ruleChoices.length} value={fields.ruleKey} onValueChange={value => setFields({ ...fields, ruleKey: value })}
                options={[{ value: "", label: m.noRule }, ...ruleChoices.map(option => criterionOption(locale,option.rule.ruleKey,option,option.label,option.rule.ruleKey))]} />
            </FormField>
          </div>}
          {selection && <RequestResourceNotice resource={scoped} locale={locale} />}
          {options?.semesters?.[0] && <p className="text-sm"><strong>{m.term}</strong> {semesterLabel(options.semesters[0].label,locale)}</p>}
          {activity && <Alert variant={activity.officialResult === "eligible" ? "info" : "warning"}>
            {d[activity.officialResult]} {activity.awardState === "not_applicable" || activity.awardState === "present" ? d[activity.awardState] : ""}
          </Alert>}
          {options?.window?.opensAt && options.window.closesAt && <p className="text-sm">
            <strong>{d.period}</strong> {participationInstant(options.window.opensAt,locale)} – {participationInstant(options.window.closesAt,locale)}
          </p>}
          {options && ["closed","unconfigured","unavailable"].includes(options.availability) &&
            <Alert variant="warning">{options.availability === "closed" ? d.closed : options.availability === "unconfigured" ? d.unconfigured : d.unavailable}</Alert>}
          {!!options?.potentialMatches?.length && <div className="space-y-2 rounded-xl border border-divider bg-surface-muted p-4 text-sm">
            <h2 className="font-semibold text-heading">{m.matches}</h2><p>{m.matchHint}</p>
            <ul className="list-disc space-y-1 pl-5">{options.potentialMatches.map(match => {
              const label = match.subjectLabel ?? match.requestId;
              return <li key={match.requestId}>{match.hasAuthorizedDetail
                ? <Link className="text-primary underline" href={requestsHref(`/${match.requestId}`)}>{label}</Link>
                : label} · {requestStatus[locale][match.status]}</li>;
            })}</ul>
          </div>}
          <FormField label={m.file} required hideRequirementBadge hint={m.fileHint} error={fieldProblem("uploadHandles")}>
            <EvidenceFileInput locale={locale} multiple accept=".pdf,.jpg,.jpeg,.png" aria-label={m.file}
              onChange={event => {
                const selected = Array.from(event.currentTarget.files ?? []).map(file => ({ file, key: crypto.randomUUID() }));
                setFiles(previous => [...previous, ...selected].slice(0, 100));
                event.currentTarget.value = "";
              }} />
          </FormField>
          {!!files.length && <ul className="space-y-2">{files.map(item => <li key={item.key} className="flex flex-wrap items-center gap-2 border-b border-divider pb-2 text-sm">
            <span className="min-w-0 break-all">{item.file.name}</span>
            {item.error && <span role="alert" className="text-danger">{m[item.error]}</span>}
            <Button type="button" size="sm" variant="ghost" aria-label={`${m.remove} ${item.file.name}`}
              onClick={() => setFiles(files.filter(file => file.key !== item.key))}>{m.remove}</Button>
          </li>)}</ul>}
        </fieldset>
        {notice && !confirmation && <Alert variant="error">{m[notice]}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={!options?.contextToken || !supportedClaim || !!busy || !!confirmation}>{busy === "uploading" ? m.uploading : m.review}</Button>
          <Button type="button" disabled={!!busy || !!confirmation} variant="outline" onClick={reset}>{m.cancel}</Button>
        </div>
      </form>
      <Dialog open={!!confirmation} title={m.review} onClose={() => { if (!busy && !uncertain) setConfirmation(null); }}>
        {confirmation && <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-2 break-words text-sm">
            <dt>{isRecognition ? m.subject : d.subject}</dt><dd>{appealSubjectLabel(locale,confirmation.appealSubject,confirmation.subject)}</dd>
            {isRecognition && <><dt>{m.category}</dt><dd>{confirmation.category}</dd></>}
            <dt>{m.term}</dt><dd>{semesterLabel(confirmation.semester,locale)}</dd>
            {isRecognition && <><dt>{m.rule}</dt><dd>{confirmation.ruleLabel ? criterionText(locale,confirmation.ruleDisplay,confirmation.ruleLabel,confirmation.input.type === "external_recognition" ? confirmation.input.proposedRule?.ruleKey : undefined) : m.noRule}</dd></>}
            {confirmation.input.type === "non_activity_score_appeal" && <><dt>{d.claim}</dt><dd>{d[confirmation.input.claim]}</dd></>}
            <dt>{m.description}</dt><dd>{confirmation.input.description}</dd>
            <dt>{m.file}</dt><dd>{files.map(file => file.file.name).join(", ")}</dd>
          </dl>
          {notice && <Alert variant="error">{m[notice]}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button type="button" disabled={!!busy} onClick={() => void confirm()}>
              {busy === "submitting" ? m.submitting : uncertain ? m.retry : m.confirm}
            </Button>
            <Button type="button" disabled={!!busy || uncertain} variant="outline" onClick={() => setConfirmation(null)}>{m.back}</Button>
          </div>
        </div>}
      </Dialog>
    </>}
  </RequestLayout>;
}
