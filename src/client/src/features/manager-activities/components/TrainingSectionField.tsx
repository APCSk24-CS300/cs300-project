"use client";

import { policyDisplay } from "@/features/participation-shared/policy-display";
import { useLocale, useTranslations } from "next-intl";
import { msg } from "@/i18n/message";
import { useMessage } from "@/i18n/useMessage";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useWatch, type Control, type UseFormSetValue } from "react-hook-form";
import { NavItemIcon } from "@/components/icons/NavIcons";
import { Badge } from "@/components/ui/Badge";
import { IndeterminateBar } from "@/components/ui/IndeterminateBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { FormField } from "@/components/ui/FormField";
import { inputClasses } from "@/components/ui/TextInput";
import { isApiError } from "@/libs/api-client";
import { cn } from "@/libs/cn";
import { toUserMessage } from "@/libs/error-messages";
import { plainTextOf, type RichDoc } from "@/libs/rich-document";
import { MAX_SECTION_REASON, type ActivityFormValues } from "@/features/manager-activities/mappers/activity-form";
import { trainingSectionService } from "@/features/manager-activities/services/training-section.service";
import type {
  ActivityTrainingSection, TrainingSectionList, TrainingSectionSuggestion, TrainingSectionSuggestionResult,
} from "@/features/manager-activities/types/manager-activities";

/** The server asks for at least this much description before it suggests (contract TrainingSectionSuggestionRequest). */
export const MIN_SUGGEST_CHARS = 20;
const MAX_SUGGEST_CHARS = 5000;
const DEFAULT_RETRY_SECONDS = 30;
/** After this long the waiting line adds a "still working" note, so a slow answer does not look stuck. */
const SLOW_AFTER_MS = 6000;
/** Saved as the reason when the manager picks a section from the list rather than from an AI suggestion (the server needs one). */
export const MANUAL_SECTION_REASON = "Chosen by the manager from the training policy section list.";

type ListState = { kind: "idle" } | { kind: "loading" } | { kind: "ready"; list: TrainingSectionList } | { kind: "error"; text: string };
type SuggestState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; result: TrainingSectionSuggestionResult }
  | { kind: "error"; text: string }
  | { kind: "busy"; until: number };

const CONFIDENCE: Record<TrainingSectionSuggestion["confidence"], { tone: "success" | "info" | "warning"; label: "high" | "medium" | "low" }> = {
  high: { tone: "success", label: "high" },
  medium: { tone: "info", label: "medium" },
  low: { tone: "warning", label: "low" },
};

type Props = {
  control: Control<ActivityFormValues>;
  setValue: UseFormSetValue<ActivityFormValues>;
  readOnly: boolean;
  /** The section as saved, so that its title shows before the list loads or when it belongs to an older policy. */
  saved?: ActivityTrainingSection | null;
  sectionError?: string;
  reasonError?: string;
  className?: string;
};

function retryAfterOf(error: unknown): number {
  if (!isApiError(error)) return DEFAULT_RETRY_SECONDS;
  const fromBody = Number(error.body.retryAfterSeconds);
  const seconds = error.retryAfterSeconds ?? (Number.isFinite(fromBody) ? fromBody : DEFAULT_RETRY_SECONDS);
  return Math.max(1, Math.ceil(seconds));
}

/** Plain wording for every failure: the server's own text is technical and English only, so it is never shown here. */
function suggestErrorText(error: unknown): string {
  if (!isApiError(error)) return msg("managerActivities.trainingSection.failed");
  if (error.status === 0) return msg("managerActivities.trainingSection.network");
  if (error.status === 503) return msg("managerActivities.trainingSection.unavailable");
  if (error.status === 403) return msg("managerActivities.trainingSection.forbidden");
  if (error.status === 400) return msg("managerActivities.trainingSection.tooShort", { count: MIN_SUGGEST_CHARS });
  return msg("managerActivities.trainingSection.failed");
}

const ITEM = "flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-sm text-text hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:outline-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-60";

/**
 * The training policy section an activity fits (spec 010-rag-section-suggestions), as a drop-down. Its first line is "Suggestion by AI": it
 * asks for the three sections closest to the description typed so far (nothing is saved by asking), shows them above the line and goes
 * away; below the line is every section of the policy. The choice is saved with the activity as `proposed` (Student Affairs confirms it),
 * with the AI reason, or a fixed reason when it was picked from the list. The list works without the AI, which may be off or busy.
 */
export function TrainingSectionField({ control, setValue, readOnly, saved, sectionError, reasonError, className }: Props) {
  const t = useTranslations("managerActivities.trainingSection");
  const tm = useMessage();
  const locale = useLocale();
  const [list, setList] = useState<ListState>({ kind: "idle" });
  const [suggest, setSuggest] = useState<SuggestState>({ kind: "idle" });
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const sectionKey = useWatch({ control, name: "trainingSectionKey" }) ?? "";
  const selectedPolicy = useWatch({ control, name: "trainingPolicyKey" }) ?? "";
  const title = useWatch({ control, name: "title" }) ?? "";
  const descriptionDoc = useWatch({ control, name: "descriptionDoc" }) as RichDoc | null;
  const description = plainTextOf(descriptionDoc).trim();

  // The list is loaded when the manager reaches for the field (focus, hover or open), not when the form mounts, so opening an
  // activity does no extra request. It is loaded on mount only when a saved section has no title to show without it.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const requested = useRef(false);
  const fetchList = useCallback(() => {
    requested.current = true;
    trainingSectionService.list().then(
      (data) => { if (mounted.current) setList({ kind: "ready", list: data }); },
      (error: unknown) => { if (mounted.current) setList({ kind: "error", text: toUserMessage(error, "load") }); },
    );
  }, []);
  const ensureList = useCallback(() => {
    if (requested.current) return;
    setList({ kind: "loading" });
    fetchList();
  }, [fetchList]);
  const savedMatches = saved?.sectionKey === sectionKey && saved.policyKey === selectedPolicy;
  useEffect(() => {
    // the state is only set when the request settles, never synchronously inside the effect
    if (sectionKey && !(savedMatches && (saved.title || saved.display)) && !requested.current) fetchList();
  }, [sectionKey, savedMatches, saved, fetchList]);
  const retryList = () => {
    setList({ kind: "loading" });
    fetchList();
  };

  // the 429 countdown: the AI line comes back when the server said it may be tried again
  const busyUntil = suggest.kind === "busy" ? suggest.until : null;
  useEffect(() => {
    if (busyUntil === null) return;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= busyUntil) setSuggest({ kind: "idle" });
    }, 1000);
    return () => clearInterval(timer);
  }, [busyUntil]);
  const secondsLeft = busyUntil === null ? 0 : Math.max(0, Math.ceil((busyUntil - now) / 1000));

  // a slow answer gets a "still working" note after a few seconds
  const [slow, setSlow] = useState(false);
  const loading = suggest.kind === "loading";
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [loading]);

  // a click outside closes the list
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const policyKey = list.kind === "ready" ? list.list.policyKey : null;
  const items = list.kind === "ready" ? list.list.items : [];
  const chosen = items.find((s) => s.sectionKey === sectionKey && s.policyKey === selectedPolicy);
  const triggerLabel = !sectionKey
    ? t("choose")
    : chosen ? `${chosen.sectionKey} · ${policyDisplay(locale,chosen.display,"label",chosen.title)}`
      : savedMatches && (saved.title || saved.display) ? `${saved.sectionKey} · ${policyDisplay(locale,saved.display,"label",saved.title ?? sectionKey)}` : sectionKey;

  function choose(key: string, policy: string | null, reason: string) {
    setValue("trainingSectionKey", key, { shouldDirty: true });
    setValue("trainingPolicyKey", key ? (policy ?? "") : "", { shouldDirty: true });
    setValue("trainingSectionReason", key ? reason.slice(0, MAX_SECTION_REASON) : "", { shouldDirty: true });
    setOpen(false);
    trigger.current?.focus();
  }

  function chooseFromList(key: string) {
    // the saved section keeps its saved reason; any other pick from the list gets the fixed one
    const reason = saved && saved.sectionKey === key && saved.policyKey === policyKey ? saved.reason : MANUAL_SECTION_REASON;
    choose(key, policyKey ?? saved?.policyKey ?? null, reason);
  }

  async function askAi() {
    if (description.length < MIN_SUGGEST_CHARS || suggest.kind === "loading" || suggest.kind === "busy") return;
    setSlow(false);
    setSuggest({ kind: "loading" });
    try {
      const trimmedTitle = title.trim().slice(0, 200);
      const result = await trainingSectionService.suggest({
        ...(trimmedTitle ? { title: trimmedTitle } : {}),
        description: description.slice(0, MAX_SUGGEST_CHARS),
      });
      setSuggest({ kind: "done", result });
    } catch (error) {
      if (isApiError(error) && error.status === 429) {
        const until = Date.now() + retryAfterOf(error) * 1000;
        setNow(Date.now());
        setSuggest({ kind: "busy", until });
      } else {
        setSuggest({ kind: "error", text: suggestErrorText(error) });
      }
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const entries = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
    const at = entries.indexOf(document.activeElement as HTMLButtonElement);
    const next = at === -1 ? 0 : (at + (event.key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length;
    entries[next]?.focus();
  }

  const tooShort = description.length < MIN_SUGGEST_CHARS;
  const hint = policyDisplay(locale,chosen?.display ?? (savedMatches ? saved.display : undefined),"description",chosen?.summary ?? t("hint"));
  const showAiButton = suggest.kind !== "done";
  // What the field says under itself while the list is closed, so an answer that arrives after the list was closed is not missed.
  const closedStatus = open ? null
    : suggest.kind === "loading" ? t("closedLoading")
      : suggest.kind === "done" ? (suggest.result.suggestions.length > 0 ? t("closedDone") : t("closedEmpty"))
        : suggest.kind === "error" ? t("closedError") : null;

  return (
    <div ref={root} className={cn("relative", className)} onKeyDown={onKeyDown}>
      <FormField label={t("label")} size="comfortable" hint={hint} error={sectionError ?? reasonError}>
        <button
          ref={trigger}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          disabled={readOnly}
          onFocus={ensureList}
          onMouseEnter={ensureList}
          onClick={() => {
            ensureList();
            setOpen((o) => !o);
          }}
          className={cn(inputClasses, "flex items-center justify-between gap-2 text-left", !sectionKey && "text-placeholder")}
        >
          <span className="truncate">{triggerLabel}</span>
          <span aria-hidden="true" className="text-xs text-text-muted">▾</span>
        </button>
      </FormField>
      {closedStatus ? (
        <div role="status" className={cn("mt-1.5 flex flex-col gap-1 text-xs", suggest.kind === "error" ? "text-danger" : "text-text-muted")}>
          <span className="flex items-center gap-1.5">
            <NavItemIcon id="assistant" className={cn("size-3.5 shrink-0 text-primary", suggest.kind === "loading" && "motion-safe:animate-pulse")} />
            {closedStatus}
          </span>
          {suggest.kind === "loading" ? <IndeterminateBar label={t("closedLoading")} className="h-1" /> : null}
        </div>
      ) : null}

      {open ? (
        <div
          ref={panel}
          id={panelId}
          role="dialog"
          aria-label={t("dialog")}
          className="absolute left-0 right-0 top-[5.25rem] z-30 max-h-[26rem] overflow-y-auto rounded-2xl border border-border-subtle bg-surface p-1.5 shadow-card animate-pop-in"
        >
          {/* above the line: the AI line, then the three suggestions once asked */}
          {showAiButton ? (
            <>
              <button
                type="button"
                className={cn(ITEM, "items-center font-semibold text-primary")}
                onClick={() => void askAi()}
                disabled={tooShort || suggest.kind === "loading" || suggest.kind === "busy"}
              >
                <NavItemIcon id="assistant" className={cn("size-4 shrink-0", suggest.kind === "loading" && "motion-safe:animate-pulse")} />
                <span className="flex-1">
                  {suggest.kind === "loading" ? t("finding") : suggest.kind === "busy" ? t("busyButton", { seconds: secondsLeft }) : t("suggest")}
                </span>
              </button>
              {suggest.kind === "loading" ? <Thinking slow={slow} /> : null}
              {tooShort ? <p className="px-3 pb-1 text-xs text-text-muted">{t("tooShort", { count: MIN_SUGGEST_CHARS })}</p> : null}
              {suggest.kind === "busy" ? <p role="status" className="px-3 pb-1 text-xs text-warning">{t("busy", { seconds: secondsLeft })}</p> : null}
              {suggest.kind === "error" ? <p role="alert" className="px-3 pb-1 text-xs text-danger">{tm(suggest.text)}</p> : null}
            </>
          ) : (
            <Suggestions result={suggest.result} chosen={chosen} sections={items}
              onChoose={(s) => choose(s.sectionKey, s.policyKey, s.reason)}
              onAskAgain={tooShort ? undefined : () => void askAi()} />
          )}

          <hr className="my-1.5 border-divider" />

          {/* below the line: every section of the policy */}
          <div role="group" aria-label={t("all")}>
            {list.kind === "loading" || list.kind === "idle" ? <p className="px-3 py-2 text-sm text-text-muted">{t("loading")}</p> : null}
            {list.kind === "error" ? (
              <p className="px-3 py-2 text-sm text-danger">
                {tm(list.text)}{" "}
                <button type="button" className="font-semibold underline" onClick={retryList}>{t("retry")}</button>
              </p>
            ) : null}
            {list.kind === "ready" ? (
              <>
                <button type="button" className={cn(ITEM, "text-text-muted")} aria-pressed={!sectionKey} onClick={() => chooseFromList("")}>
                  <span aria-hidden="true" className="w-3">{!sectionKey ? "✓" : ""}</span>
                  <span className="flex-1">{t("none")}</span>
                </button>
                {items.map((s) => (
                  <button key={s.sectionKey} type="button" className={ITEM} aria-pressed={s === chosen} onClick={() => chooseFromList(s.sectionKey)}>
                    <span aria-hidden="true" className="w-3 text-primary">{s === chosen ? "✓" : ""}</span>
                    <span className="flex-1">
                      <span className="font-semibold text-heading">{s.sectionKey}</span> · {policyDisplay(locale,s.display,"label",s.title)}
                    </span>
                  </button>
                ))}
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** The waiting state: a pulsing line and three shimmering placeholder rows where the suggestions will appear. */
function Thinking({ slow }: { slow: boolean }) {
  const t = useTranslations("managerActivities.trainingSection");
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-2 px-3 pb-2 pt-1">
      <p className="text-xs text-text-muted">{t("thinking")}</p>
      <IndeterminateBar label={t("finding")} className="h-1" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-1.5 py-1">
          <Skeleton className="h-3.5 w-3/5" />
          <Skeleton className="h-3 w-11/12" />
        </div>
      ))}
      {slow ? <p className="text-xs text-text-muted">{t("slow")}</p> : null}
    </div>
  );
}

function AskAgain({ onClick }: { onClick?: () => void }) {
  const t = useTranslations("managerActivities.trainingSection");
  if (!onClick) return null;
  return (
    <button type="button" className={cn(ITEM, "items-center text-xs font-semibold text-primary")} onClick={onClick}>
      <NavItemIcon id="assistant" className="size-3.5 shrink-0" />
      <span className="flex-1">{t("askAgain")}</span>
    </button>
  );
}

function Suggestions({ result, chosen, sections, onChoose, onAskAgain }: {
  result: TrainingSectionSuggestionResult;
  chosen?: TrainingSectionList["items"][number];
  sections: TrainingSectionList["items"];
  onChoose: (s: TrainingSectionSuggestion) => void;
  onAskAgain?: () => void;
}) {
  const t = useTranslations("managerActivities.trainingSection");
  const locale = useLocale();
  if (result.status === "index_not_ready") {
    return <><p role="status" className="px-3 py-2 text-sm text-text-muted">{t("indexNotReady")}</p><AskAgain onClick={onAskAgain} /></>;
  }
  if (result.suggestions.length === 0) {
    return <><p role="status" className="px-3 py-2 text-sm text-text-muted">{t("noMatch")}</p><AskAgain onClick={onAskAgain} /></>;
  }
  return (
    <div role="group" aria-label={t("suggested")} className="animate-fade-in">
      <p className="flex items-center gap-1.5 px-3 pt-1 text-xs font-semibold uppercase tracking-wide text-primary">
        <NavItemIcon id="assistant" className="size-3.5 shrink-0" />
        {t("byAi")}
      </p>
      {result.status === "no_match"
        ? <p role="status" className="px-3 pt-1 text-xs text-warning">{t("closest")}</p>
        : <p role="status" className="px-3 pt-1 text-xs text-success">{t("found", { count: result.suggestions.length })}</p>}
      {!result.grounded ? <p className="px-3 pt-1 text-xs text-text-muted">{t("fallback")}</p> : null}
      {result.suggestions.map((s) => {
        const tone = CONFIDENCE[s.confidence];
        const section = sections.find(item => item.policyKey === s.policyKey && item.sectionKey === s.sectionKey);
        const selected = section !== undefined && section === chosen;
        return (
          <button key={s.sectionKey} type="button" className={ITEM} aria-pressed={selected} onClick={() => onChoose(s)}>
            <span aria-hidden="true" className="w-3 text-primary">{selected ? "✓" : ""}</span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span>
                <span className="font-semibold text-heading">{s.sectionKey}</span> · {policyDisplay(locale,section?.display,"label",s.title)}
              </span>
              <Badge tone={tone.tone} withDot>{t(tone.label)}</Badge>
              <span className="line-clamp-2 text-xs text-text-muted">{s.reason}</span>
            </span>
          </button>
        );
      })}
      <p className="px-3 pt-1 text-xs text-text-muted">{t("notice")}</p>
      <AskAgain onClick={onAskAgain} />
    </div>
  );
}
