"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useWatch, type Control, type UseFormSetValue } from "react-hook-form";
import { NavItemIcon } from "@/components/icons/NavIcons";
import { Badge } from "@/components/ui/Badge";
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
/** Saved as the reason when the manager picks a section from the list rather than from an AI suggestion (the server needs one). */
export const MANUAL_SECTION_REASON = "Chosen by the manager from the training policy section list.";

type ListState = { kind: "idle" } | { kind: "loading" } | { kind: "ready"; list: TrainingSectionList } | { kind: "error"; text: string };
type SuggestState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; result: TrainingSectionSuggestionResult }
  | { kind: "error"; text: string }
  | { kind: "busy"; until: number };

const CONFIDENCE: Record<TrainingSectionSuggestion["confidence"], { tone: "success" | "info" | "warning"; label: string }> = {
  high: { tone: "success", label: "Strong match" },
  medium: { tone: "info", label: "Possible match" },
  low: { tone: "warning", label: "Weak match" },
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

function suggestErrorText(error: unknown): string {
  if (!isApiError(error)) return toUserMessage(error, "load");
  if (error.status === 503) return "AI suggestions are not available right now. Choose a section from the list.";
  if (error.status === 403) return "Your account is not allowed to use AI suggestions. Choose a section from the list.";
  if (error.status === 400) return error.details[0]?.message ?? error.message;
  return error.message || toUserMessage(error, "load");
}

const ITEM = "flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-sm text-text hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:outline-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-60";

/**
 * The training policy section an activity fits (spec 010-rag-section-suggestions), as a drop-down. Its first line is "Suggestion by AI": it
 * asks for the three sections closest to the description typed so far (nothing is saved by asking), shows them above the line and goes
 * away; below the line is every section of the policy. The choice is saved with the activity as `proposed` (Student Affairs confirms it),
 * with the AI reason, or a fixed reason when it was picked from the list. The list works without the AI, which may be off or busy.
 */
export function TrainingSectionField({ control, setValue, readOnly, saved, sectionError, reasonError, className }: Props) {
  const [list, setList] = useState<ListState>({ kind: "idle" });
  const [suggest, setSuggest] = useState<SuggestState>({ kind: "idle" });
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const sectionKey = useWatch({ control, name: "trainingSectionKey" }) ?? "";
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
  const needsTitle = Boolean(sectionKey) && !(saved?.sectionKey === sectionKey && saved.title);
  useEffect(() => {
    // the state is only set when the request settles, never synchronously inside the effect
    if (needsTitle && !requested.current) fetchList();
  }, [needsTitle, fetchList]);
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

  // a click outside closes the list
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const policyKey = list.kind === "ready" ? list.list.policyKey : null;
  const items = list.kind === "ready" ? list.list.items : [];
  const chosen = items.find((s) => s.sectionKey === sectionKey);
  const triggerLabel = !sectionKey
    ? "Choose a section"
    : chosen ? `${chosen.sectionKey} · ${chosen.title}`
      : saved?.sectionKey === sectionKey && saved.title ? `${saved.sectionKey} · ${saved.title}` : sectionKey;

  function choose(key: string, policy: string | null, reason: string) {
    setValue("trainingSectionKey", key, { shouldDirty: true });
    setValue("trainingPolicyKey", key ? (policy ?? "") : "", { shouldDirty: true });
    setValue("trainingSectionReason", key ? reason.slice(0, MAX_SECTION_REASON) : "", { shouldDirty: true });
    setOpen(false);
    trigger.current?.focus();
  }

  function chooseFromList(key: string) {
    // the saved section keeps its saved reason; any other pick from the list gets the fixed one
    const reason = saved && saved.sectionKey === key ? saved.reason : MANUAL_SECTION_REASON;
    choose(key, policyKey ?? saved?.policyKey ?? null, reason);
  }

  async function askAi() {
    if (description.length < MIN_SUGGEST_CHARS || suggest.kind === "loading" || suggest.kind === "busy") return;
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
  const hint = chosen?.summary ?? "Saved as proposed; Student Affairs confirms it.";
  const showAiButton = suggest.kind !== "done";

  return (
    <div ref={root} className={cn("relative", className)} onKeyDown={onKeyDown}>
      <FormField label="Training policy section" size="comfortable" hint={hint} error={sectionError ?? reasonError}>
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

      {open ? (
        <div
          ref={panel}
          id={panelId}
          role="dialog"
          aria-label="Choose a training policy section"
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
                <NavItemIcon id="assistant" className="size-4 shrink-0" />
                <span className="flex-1">
                  {suggest.kind === "loading" ? "Finding sections…" : suggest.kind === "busy" ? `Suggestion by AI (try again in ${secondsLeft}s)` : "Suggestion by AI"}
                </span>
              </button>
              {tooShort ? <p className="px-3 pb-1 text-xs text-text-muted">Type at least {MIN_SUGGEST_CHARS} characters of description first.</p> : null}
              {suggest.kind === "busy" ? <p role="status" className="px-3 pb-1 text-xs text-warning">The AI is busy. Try again in {secondsLeft} seconds, or choose from the list.</p> : null}
              {suggest.kind === "error" ? <p role="alert" className="px-3 pb-1 text-xs text-danger">{suggest.text}</p> : null}
            </>
          ) : (
            <Suggestions result={suggest.result} chosenKey={sectionKey} onChoose={(s) => choose(s.sectionKey, s.policyKey, s.reason)} />
          )}

          <hr className="my-1.5 border-divider" />

          {/* below the line: every section of the policy */}
          <div role="group" aria-label="All sections">
            {list.kind === "loading" || list.kind === "idle" ? <p className="px-3 py-2 text-sm text-text-muted">Loading the sections…</p> : null}
            {list.kind === "error" ? (
              <p className="px-3 py-2 text-sm text-danger">
                {list.text}{" "}
                <button type="button" className="font-semibold underline" onClick={retryList}>Try again</button>
              </p>
            ) : null}
            {list.kind === "ready" ? (
              <>
                <button type="button" className={cn(ITEM, "text-text-muted")} aria-pressed={!sectionKey} onClick={() => chooseFromList("")}>
                  <span aria-hidden="true" className="w-3">{!sectionKey ? "✓" : ""}</span>
                  <span className="flex-1">No section</span>
                </button>
                {items.map((s) => (
                  <button key={s.sectionKey} type="button" className={ITEM} aria-pressed={s.sectionKey === sectionKey} onClick={() => chooseFromList(s.sectionKey)}>
                    <span aria-hidden="true" className="w-3 text-primary">{s.sectionKey === sectionKey ? "✓" : ""}</span>
                    <span className="flex-1">
                      <span className="font-semibold text-heading">{s.sectionKey}</span> · {s.title}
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

function Suggestions({ result, chosenKey, onChoose }: { result: TrainingSectionSuggestionResult; chosenKey: string; onChoose: (s: TrainingSectionSuggestion) => void }) {
  if (result.status === "index_not_ready") {
    return <p className="px-3 py-2 text-sm text-text-muted">The policy is still being prepared for suggestions. Choose a section from the list.</p>;
  }
  if (result.suggestions.length === 0) {
    return <p className="px-3 py-2 text-sm text-text-muted">No section matches this description. Choose one from the list.</p>;
  }
  return (
    <div role="group" aria-label="Suggested sections">
      <p className="flex items-center gap-1.5 px-3 pt-1 text-xs font-semibold uppercase tracking-wide text-primary">
        <NavItemIcon id="assistant" className="size-3.5 shrink-0" />
        Suggested by AI
      </p>
      {result.status === "no_match" ? <p className="px-3 pt-1 text-xs text-warning">No section matches well. These are the closest; check them against the policy.</p> : null}
      {result.suggestions.map((s) => {
        const tone = CONFIDENCE[s.confidence];
        return (
          <button key={s.sectionKey} type="button" className={ITEM} aria-pressed={s.sectionKey === chosenKey} onClick={() => onChoose(s)}>
            <span aria-hidden="true" className="w-3 text-primary">{s.sectionKey === chosenKey ? "✓" : ""}</span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span>
                <span className="font-semibold text-heading">{s.sectionKey}</span> · {s.title}
              </span>
              <Badge tone={tone.tone} withDot>{tone.label}</Badge>
              <span className="line-clamp-2 text-xs text-text-muted">{s.reason}</span>
            </span>
          </button>
        );
      })}
      {result.notice ? <p className="px-3 pt-1 text-xs text-text-muted">{result.notice}</p> : null}
    </div>
  );
}
