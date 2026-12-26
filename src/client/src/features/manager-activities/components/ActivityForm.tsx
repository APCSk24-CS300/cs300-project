"use client";

import { msg } from "@/i18n/message";
import { useTranslations, useLocale } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { zodResolver } from "@hookform/resolvers/zod";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useFieldArray, useForm, useWatch, type Resolver } from "react-hook-form";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { LoadingState } from "@/components/ui/LoadingState";
import { Select } from "@/components/ui/Select";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { UnsavedChangesDialog } from "@/components/ui/UnsavedChangesDialog";
import { TextInput } from "@/components/ui/TextInput";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import { formatQuarterName } from "@/libs/semester";
import { plainTextOf, type RichDoc } from "@/libs/rich-document";
import { DescriptionField } from "@/features/manager-activities/components/DescriptionField";
import { SessionLocationFields } from "@/features/manager-activities/components/SessionLocationFields";
import { CriterionSelect } from "@/features/participation-shared/CriterionSelect";
import { useActivityLookups } from "@/features/manager-activities/hooks/useManagerActivities";
import { useInlineImages } from "@/features/manager-activities/hooks/useInlineImages";
import {
  activityFormSchema, EMPTY_SESSION, emptyForm, toCreateInput, toFormValues, toPayload, type ActivityFormValues,
} from "@/features/manager-activities/mappers/activity-form";
import { organizationOptionLabel, vnDateTime } from "@/features/manager-activities/mappers/format";
import { managerActivityService } from "@/features/manager-activities/services/manager-activity.service";
import { ACCESS_LABEL, TOPIC_LABEL, type AccessMode, type ActivityAttachment, type ActivityTopic, type VersionedActivity } from "@/features/manager-activities/types/manager-activities";

type Props = {
  /** Absent when creating. */
  activity?: VersionedActivity;
  /** The manager may not change this activity (not linked, or completed or cancelled). */
  readOnly?: boolean;
  onSaved: (saved: VersionedActivity, created: boolean) => void;
  /** Reload the latest copy after a conflict (UC-18 A10). */
  onReload?: () => void;
  /** The files as last listed in the Files tab, when newer than the ones read with the activity. */
  files?: ActivityAttachment[];
  scoringField?: (context: {title:string;description:string}) => ReactNode;
  onFormBlocked?: (key: string, blocked: boolean) => void;
  lifecycleBusy?: boolean;
};

type Banner = { kind: "error" | "warning"; text: string; reload?: boolean } | null;

/** Server paths such as `sessions[1].endsAt` become the form's `sessions.1.endsAt`; eligibility problems map to their inputs. */
function fieldOf(path: string): string {
  if (/^eligibility\.facultyIds/.test(path)) return "facultyIds";
  if (/^eligibility\.programIds/.test(path)) return "programIds";
  if (/^eligibility/.test(path)) return "enrollmentYears";
  if (/^description/.test(path)) return "descriptionDoc";
  if (/^trainingSection\.reason/.test(path)) return "trainingSectionReason";
  if (/^trainingSection/.test(path)) return "trainingSectionKey";
  return path.replace(/\[(\d+)\]/g, ".$1");
}

/**
 * Create or edit an activity (UC-18 steps 2 to 4, A2, A3, A8, A12 to A14, A16). The server decides what is valid: its field errors are
 * shown next to the fields, every typed value is kept on any failure, the button is disabled while a save is pending, and a lowered
 * capacity below the confirmed count asks for confirmation before it is applied.
 */
export function ActivityForm({ activity, readOnly = false, onSaved, onReload, files, scoringField, onFormBlocked, lifecycleBusy = false }: Props) {
  const locale = useLocale();
  const t = useTranslations("managerActivities.form");
  const lookups = useActivityLookups();
  const [banner, setBanner] = useState<Banner>(null);
  const tm = useMessage();
  const [ask, setAsk] = useState<{ confirmedCount: number; excessCount: number; values: ActivityFormValues } | null>(null);
  const [pending, setPending] = useState(false);
  const editing = Boolean(activity);
  // On the create form the first image saves a draft (D-094); from then on the form writes to that draft.
  const [autoDraft, setAutoDraft] = useState<VersionedActivity | null>(null);
  const [drafting, setDrafting] = useState(false);
  const current = activity ?? autoDraft ?? undefined;
  const draftValues = useRef<(() => { title: string; organizationId: string }) | null>(null);
  const createDraft = useCallback(async () => {
    const { title, organizationId } = draftValues.current!();
    if (!title || !organizationId) throw new Error(msg("managerActivities.form.needTitle"));
    setDrafting(true);
    try {
      const saved = await managerActivityService.create({ title, organizationId } as Parameters<typeof managerActivityService.create>[0]);
      setAutoDraft(saved);
      return saved.activity.activityId;
    } finally {
      setDrafting(false);
    }
  }, []);
  const images = useInlineImages(current?.activity.activityId, activity?.activity.inlineImages?.length ?? 0, activity ? undefined : createDraft);

  const form = useForm<ActivityFormValues>({
    defaultValues: activity ? toFormValues(activity.activity) : emptyForm(),
    resolver: zodResolver(activityFormSchema) as unknown as Resolver<ActivityFormValues>,
  });
  const { register, control, handleSubmit, setError, setValue, getValues, reset, formState: { errors, isDirty } } = form;
  const guard = useUnsavedChangesGuard(isDirty && !readOnly);
  const formKey = activity ? `${activity.activity.activityId}:${activity.version}` : "new";
  useEffect(() => { onFormBlocked?.(formKey, isDirty || pending || !lookups.data || readOnly); }, [onFormBlocked, formKey, isDirty, pending, lookups.data, readOnly]);
  useEffect(() => {
    draftValues.current = () => ({ title: getValues("title").trim(), organizationId: getValues("organizationId") });
  }, [getValues]);
  const knownOrganizations = lookups.data?.organizations;
  // A manager of one organization does not have to choose it.
  useEffect(() => {
    if (!activity && knownOrganizations?.length === 1 && !getValues("organizationId")) setValue("organizationId", knownOrganizations[0]!.organizationId);
  }, [activity, knownOrganizations, getValues, setValue]);
  const sessions = useFieldArray({ control, name: "sessions" });
  const sessionCount = useWatch({ control, name: "sessions" }).length;
  const waitlistOn = useWatch({ control, name: "waitlistEnabled" });
  // BR-REG-26: a waiting list needs exactly one session. Adding a second session turns it off, except on a published activity whose
  // saved waiting list is on: students may already be queued there, so the manager clears it on purpose (UI-020).
  const keepSavedWaitlist = Boolean(activity && activity.activity.status !== "draft" && activity.activity.waitlistEnabled);
  const [waitlistTurnedOff, setWaitlistTurnedOff] = useState(false);
  function addSession() {
    if (sessions.fields.length >= 1 && getValues("waitlistEnabled") && !keepSavedWaitlist) {
      setValue("waitlistEnabled", false, { shouldDirty: true });
      setWaitlistTurnedOff(true);
    }
    sessions.append({ ...EMPTY_SESSION });
  }
  const scoringTitle = useWatch({control,name:"title"}) ?? "";
  const scoringDescription = plainTextOf(useWatch({control,name:"descriptionDoc"}) as RichDoc | null).trim();

  async function save(values: ActivityFormValues, confirmCapacityReduction = false) {
    if (pending || drafting || readOnly || lifecycleBusy) return;
    setPending(true);
    setBanner(null);
    try {
      // The old reference-only classification is no longer edited in this field.
      // Omit it on PATCH so existing proposals/confirmations remain untouched.
      const { trainingSection: _legacyReference, ...patch } = toPayload(values);
      const saved = current
        ? await managerActivityService.update(current.activity.activityId, { ...patch, ...(confirmCapacityReduction ? { confirmCapacityReduction: true } : {}) }, current.version)
        : await managerActivityService.create(toCreateInput(values));
      setAsk(null);
      reset(values); // saved: nothing is unsaved any more, so leaving is not blocked
      onSaved(saved, !activity);
    } catch (error) {
      setAsk(null);
      if (!isApiError(error)) {
        setBanner({ kind: "error", text: toUserMessage(error, "load") });
      } else if (error.code === "CAPACITY_CONFIRMATION_REQUIRED") {
        setAsk({ confirmedCount: Number(error.body.confirmedCount ?? 0), excessCount: Number(error.body.excessCount ?? 0), values });
      } else if (error.code === "PRECONDITION_FAILED") {
        setBanner({ kind: "warning", text: msg("managerActivities.form.conflict"), reload: true });
      } else if (error.code === "VALIDATION_FAILED" && error.details.length > 0) {
        for (const d of error.details) {
          // The server explains in English; the rules the form knows are shown in the manager's language.
          const message = d.field === "waitlistEnabled" && d.code === "RULE_VIOLATION" ? msg("managerActivities.form.waitlistOneSession") : d.message;
          setError(fieldOf(d.field) as never, { type: "server", message });
        }
        setBanner({ kind: "error", text: msg("managerActivities.form.attention") });
      } else if (error.status === 403) {
        setBanner({ kind: "error", text: msg("managerActivities.form.notAllowed") });
      } else {
        setBanner({ kind: "error", text: error.message || toUserMessage(error, "load") });
      }
    } finally {
      setPending(false);
    }
  }

  if (lookups.status === "forbidden") return <ForbiddenView dashboardHref="/manager/dashboard" />;
  if (lookups.status === "loading") return <LoadingState label={t("loading")} />;
  if (lookups.status === "error" || !lookups.data) {
    return <ErrorState className="min-h-0" title={t("loadFailed")} description={toUserMessage(lookups.error, "load")} onRetry={lookups.retry} />;
  }
  const { organizations, faculties, categories, semesters, campuses, programs } = lookups.data;
  const err = (name: string) => (errors as Record<string, { message?: string } | undefined>)[name]?.message;
  const sessionErr = (i: number, name: string) => (errors.sessions?.[i] as Record<string, { message?: string }> | undefined)?.[name]?.message;

  if (!editing && organizations.length === 0) {
    return <Alert variant="warning" title={t("noOrganizationTitle")}>{t("noOrganization")}</Alert>;
  }

  return (
    <form onSubmit={handleSubmit((v) => save(v))} noValidate aria-label={editing ? t("editLabel") : t("createLabel")} className="flex flex-col gap-6">
      {banner ? (
        <Alert variant={banner.kind} title={banner.kind === "warning" ? t("changedTitle") : undefined}>
          <span>{tm(banner.text)} </span>
          {banner.reload && onReload ? (
            <button type="button" className="font-semibold underline" onClick={onReload}>
              {t("loadLatest")}
            </button>
          ) : null}
        </Alert>
      ) : null}
      <UnsavedChangesDialog open={guard.open} onStay={guard.stay} onLeave={guard.leave} />
      {readOnly ? <Alert variant="info">{t("readOnly")}</Alert> : null}

      {autoDraft ? (
        <Alert variant="info">{t("autoDraft")}</Alert>
      ) : null}

      <div className="flex flex-col gap-6">
        <SurfaceCard className="flex flex-col gap-4 p-6">
          <h2 className="text-lg font-semibold text-heading">{t("basics")}</h2>
          <fieldset disabled={readOnly || pending || lifecycleBusy}>
            <FormField label={t("title")} size="comfortable" required error={err("title")}>
              <TextInput {...register("title")} maxLength={200} />
            </FormField>
          </fieldset>
          <DescriptionField
            control={control}
            lookups={lookups.data}
            readOnly={readOnly}
            disabled={pending || lifecycleBusy}
            hint={current ? t("descriptionHint") : `${t("descriptionHint")} ${t("firstImage")}`}
            error={err("descriptionDoc")}
            loadImage={images.loadImage}
            onUploadImage={images.onUploadImage}
            imageCount={images.imageCount}
            maxImages={images.maxImages}
            files={current ? (files ?? current.activity.files ?? []) : null}
          />
          <fieldset disabled={readOnly || pending || lifecycleBusy}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label={t("organization")} size="comfortable" required error={err("organizationId")}>
              <Select {...register("organizationId")} disabled={Boolean(current) || readOnly} options={organizations.map((o) => ({ value: o.organizationId, label: tm(organizationOptionLabel(o)) }))} placeholder={t("choose")} />
            </FormField>
            <FormField label={t("category")} size="comfortable" error={err("categoryId")}>
              <Select {...register("categoryId")} options={categories.map((c) => ({ value: c.categoryId, label: c.name }))} placeholder={t("choose")} />
            </FormField>
            <FormField label={t("topic")} size="comfortable" error={err("topic")} className="sm:col-start-1">
              <Select {...register("topic")} options={(Object.keys(TOPIC_LABEL) as ActivityTopic[]).map((v) => ({ value: v, label: tm(TOPIC_LABEL[v]) }))} />
            </FormField>
            {scoringField?.({title:scoringTitle,description:scoringDescription}) ?? ((!current || current.activity.status === "draft") && <FormField
              label={locale === "vi" ? "Mục quy định tính điểm rèn luyện" : "Participation scoring criterion"} size="comfortable" required>
              <CriterionSelect disabled value="" onValueChange={()=>{}} options={[{value:"",label:locale === "vi" ? "Lưu bản nháp để chọn mục" : "Save draft to choose a criterion"}]}/>
            </FormField>)}
          </div>
          </fieldset>
        </SurfaceCard>

        <fieldset disabled={readOnly || pending || lifecycleBusy} className="flex flex-col gap-6">

        <SurfaceCard className="flex flex-col gap-4 p-6">
          <h2 className="text-lg font-semibold text-heading">{t("semesters")}</h2>
          <p className="text-sm text-text-muted">{t("semestersHelp")}</p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <FormField label={t("semester")} size="comfortable" error={err("semesterId")}>
              <Select {...register("semesterId")} options={semesters.map((s) => ({ value: s.semesterId, label: formatQuarterName(s.name) }))} placeholder={t("choose")} />
            </FormField>
            <FormField label={t("secondSemester")} size="comfortable" hint={t("secondHint")} error={err("secondSemesterId")}>
              <Select {...register("secondSemesterId")} options={semesters.map((s) => ({ value: s.semesterId, label: formatQuarterName(s.name) }))} placeholder={t("none")} />
            </FormField>
            <FormField label={t("scoringSemester")} size="comfortable" error={err("scoringSemesterId")}>
              <Select {...register("scoringSemesterId")} options={semesters.map((s) => ({ value: s.semesterId, label: formatQuarterName(s.name) }))} placeholder={t("choose")} />
            </FormField>
          </div>
        </SurfaceCard>

        <SurfaceCard className="flex flex-col gap-4 p-6">
          <h2 className="text-lg font-semibold text-heading">{t("who")}</h2>
          <FormField label={t("year")} size="comfortable" hint={t("yearHint")} error={err("enrollmentYears")}>
            <TextInput {...register("enrollmentYears")} inputMode="numeric" placeholder="2024, 2025" />
          </FormField>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-[0.9375rem] font-semibold text-heading">{t("faculties")}</legend>
            <p className="text-sm text-text-muted">{t("everyFaculty")}</p>
            <div className="flex flex-wrap gap-4">
              {faculties.map((f) => (
                <label key={f.facultyId} className="flex cursor-pointer items-center gap-2 text-[0.9375rem] text-text">
                  <input type="checkbox" className="size-4 accent-primary" value={f.facultyId} {...register("facultyIds")} />
                  {f.name}
                </label>
              ))}
            </div>
            {err("facultyIds") ? <p className="text-sm text-danger">{tm(err("facultyIds"))}</p> : null}
          </fieldset>
          {programs.length > 0 ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="text-[0.9375rem] font-semibold text-heading">{t("programs")}</legend>
              <p className="text-sm text-text-muted">{t("everyProgram")}</p>
              <div className="flex flex-wrap gap-4">
                {programs.map((p) => (
                  <label key={p.programId} className="flex cursor-pointer items-center gap-2 text-[0.9375rem] text-text">
                    <input type="checkbox" className="size-4 accent-primary" value={p.programId} {...register("programIds")} />
                    {p.code} · {p.name}
                  </label>
                ))}
              </div>
              {err("programIds") ? <p className="text-sm text-danger">{tm(err("programIds"))}</p> : null}
            </fieldset>
          ) : null}
        </SurfaceCard>

        <SurfaceCard className="flex flex-col gap-4 p-6">
          <h2 className="text-lg font-semibold text-heading">{t("registration")}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={t("opens")} size="comfortable" error={err("registrationOpensAt")}>
              <TextInput type="datetime-local" {...register("registrationOpensAt")} />
            </FormField>
            <FormField label={t("closes")} size="comfortable" error={err("registrationClosesAt")}>
              <TextInput type="datetime-local" {...register("registrationClosesAt")} />
            </FormField>
          </div>
          <p className="text-sm text-text-muted">
            {t("deadline")}{" "}
            <strong className="text-heading">{activity ? vnDateTime(activity.activity.cancellationDeadline, locale) : t("deadlinePending")}</strong>. {t("deadlineRule")}
          </p>
           <p className="text-sm text-text-muted">{t("sessionCapacityOnly")}</p>
          <label className="flex cursor-pointer items-center gap-2 text-[0.9375rem] text-text">
            {/* Locked only while it is off: a checked box with several sessions can always be cleared. */}
            <input type="checkbox" className="size-4 accent-primary" {...register("waitlistEnabled")} disabled={sessionCount > 1 && !waitlistOn} />
            {t("waitlist")} {sessionCount > 1 ? t("waitlistOne") : ""}
          </label>
          {waitlistTurnedOff && sessionCount > 1 && !waitlistOn ? <p className="text-sm text-text-muted" role="status">{t("waitlistTurnedOff")}</p> : null}
          {err("waitlistEnabled") ? <p className="text-sm text-danger">{tm(err("waitlistEnabled"))}</p> : null}
        </SurfaceCard>

        <SurfaceCard className="flex flex-col gap-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-heading">{t("sessions")}</h2>
            <Button type="button" variant="outline" size="sm" onClick={addSession}>
              {t("addSession")}
            </Button>
          </div>
          {err("sessions") ? <p className="text-sm text-danger">{tm(err("sessions"))}</p> : null}
          {sessions.fields.length === 0 ? <p className="text-sm text-text-muted">{t("noSessions")}</p> : null}
          {sessions.fields.map((field, i) => (
            <fieldset key={field.id} className="flex flex-col gap-3 rounded-xl border border-divider bg-surface-muted/30 p-4">
              <legend className="px-1 text-sm font-semibold text-heading">{t("session", { number: String(i + 1) })}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label={t("starts")} size="comfortable" error={sessionErr(i, "startsAt")}>
                  <TextInput type="datetime-local" {...register(`sessions.${i}.startsAt` as const)} />
                </FormField>
                <FormField label={t("ends")} size="comfortable" error={sessionErr(i, "endsAt")}>
                  <TextInput type="datetime-local" {...register(`sessions.${i}.endsAt` as const)} />
                </FormField>
                <FormField label={t("access")} size="comfortable" error={sessionErr(i, "accessMode")}>
                  <Select {...register(`sessions.${i}.accessMode` as const)} options={(Object.keys(ACCESS_LABEL) as AccessMode[]).map((v) => ({ value: v, label: tm(ACCESS_LABEL[v]) }))} />
                </FormField>
                <FormField label={t("sessionCapacity")} size="comfortable" hint={t("optional")} error={sessionErr(i, "capacity")}>
                  <TextInput {...register(`sessions.${i}.capacity` as const)} inputMode="numeric" />
                </FormField>
                {/* UI-019: offline and hybrid sessions take a campus and a room (or a typed place); online and hybrid ones a link. */}
                <SessionLocationFields
                  form={form}
                  index={i}
                  campuses={campuses}
                  savedRoom={current?.activity.sessions.find((s) => s.sessionId === field.sessionId)?.room}
                  roomError={sessionErr(i, "roomId")}
                  locationError={sessionErr(i, "location")}
                  linkError={sessionErr(i, "accessLink")}
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-text">
                <input type="checkbox" className="size-4 accent-primary" {...register(`sessions.${i}.mandatory` as const)} />
                <span>
                  <span className="font-medium text-heading">{t("requiredSession")}</span>
                  <span className="ml-1.5 text-text-muted">{t("requiredSessionHint")}</span>
                </span>
              </label>
              {sessionErr(i, "mandatory") ? <p className="text-sm text-danger">{tm(sessionErr(i, "mandatory"))}</p> : null}
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="border-danger/30 text-danger hover:border-danger/50 hover:bg-danger-surface"
                  onClick={() => sessions.remove(i)}
                  aria-label={t("removeSessionName", { number: String(i + 1) })}
                >
                  {t("removeSession")}
                </Button>
              </div>
            </fieldset>
          ))}
          <FormField label={t("minimum")} size="comfortable" hint={t("minimumHint")} error={err("minAttendedSessions")}>
            <TextInput {...register("minAttendedSessions")} inputMode="numeric" className="max-w-40" />
          </FormField>
        </SurfaceCard>
        </fieldset>
      </div>

      {readOnly ? null : (
        <div className="flex flex-wrap gap-3 border-t border-divider pt-4">
          <Button type="submit" isLoading={pending} disabled={pending || drafting || lifecycleBusy}>
            {pending ? t("saving") : editing ? t("saveChanges") : t("saveDraft")}
          </Button>
          <Button href="/manager/activities" variant="outline">
            {t("cancel")}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={ask !== null}
        title={t("reduceQuestion")}
        confirmLabel={t("reduce")}
        onConfirm={() => ask && void save(ask.values, true)}
        onCancel={() => setAsk(null)}
      >
        {ask ? (
          <p>
            {t("reduceBody", { confirmed: String(ask.confirmedCount), excess: String(ask.excessCount) })}
          </p>
        ) : null}
      </ConfirmDialog>
    </form>
  );
}
