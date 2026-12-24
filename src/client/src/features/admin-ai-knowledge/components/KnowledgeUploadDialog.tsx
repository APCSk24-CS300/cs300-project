"use client";

import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { inputClasses } from "@/components/ui/TextInput";
import { isApiError } from "@/libs/api-client";
import { cn } from "@/libs/cn";
import { toUserMessage } from "@/libs/error-messages";
import type { AdminAiKnowledgeService } from "@/features/admin-ai-knowledge/services/admin-ai-knowledge.service";
import {
  FACULTY_ID_PATTERN,
  KNOWLEDGE_AUDIENCES,
  KNOWLEDGE_FILE_EXTENSIONS,
  KNOWLEDGE_MAX_BYTES,
  KNOWLEDGE_MAX_FACULTIES,
  KNOWLEDGE_REASON_MAX,
  KNOWLEDGE_TITLE_MAX,
  KNOWLEDGE_TYPES,
  SOURCE_ID_PATTERN,
  utf8Bytes,
  type KnowledgeAudience,
  type KnowledgeSource,
  type KnowledgeType,
  type KnowledgeUploadResult,
} from "@/features/admin-ai-knowledge/types/admin-ai-knowledge";

type Field = "sourceType" | "sourceId" | "title" | "contentMd" | "audience" | "facultyIds" | "validUntil" | "reason";

/** What the dialog reports back: indexed, or failed part-way with some pieces already live (the list must reload). */
export type UploadOutcome = { kind: "done"; result: KnowledgeUploadResult } | { kind: "partial" };

const isKnowledgeType = (value: string): value is KnowledgeType => (KNOWLEDGE_TYPES as readonly string[]).includes(value);
const isAudience = (value: string): value is KnowledgeAudience => (KNOWLEDGE_AUDIENCES as readonly string[]).includes(value);
/** The server's default audience: managers for hosting rules and venues, everyone otherwise. */
const defaultAudience = (type: KnowledgeType): KnowledgeAudience => (type === "hosting_rule" || type === "venue_list" ? "manager" : "public");

/** Today in Asia/Ho_Chi_Minh as YYYY-MM-DD, the smallest date the picker offers. */
function todayInVietnam(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** A picked day as the end of that day in Vietnam (the server wants a future ISO 8601 time). */
const endOfDay = (day: string) => `${day}T23:59:59+07:00`;

/**
 * Upload or replace one knowledge document (FR-037). The text is pasted or read from a .md or .txt file; the server takes
 * the text, not the file, and keeps no copy to edit, so a replacement needs the full new text. Every check the server
 * makes (type, id, title, size, audience, faculties, date, reason) runs here first; the server's own field errors are
 * shown on their fields.
 */
export function KnowledgeUploadDialog({ open, replacing, service, onClose, onUploaded }: {
  open: boolean;
  /** The source being replaced: its type and id are kept. Null for a new document. */
  replacing: KnowledgeSource | null;
  service: AdminAiKnowledgeService;
  onClose: () => void;
  onUploaded: (outcome: UploadOutcome) => void;
}) {
  const t = useTranslations("adminAiKnowledge");
  return (
    <Dialog
      open={open}
      title={replacing ? t("replaceTitle", { title: replacing.title }) : t("uploadTitle")}
      description={replacing ? t("replaceDescription") : t("uploadDescription")}
      onClose={onClose}
      className="w-[min(94vw,44rem)]"
    >
      {open ? <UploadForm key={replacing ? `${replacing.sourceType}/${replacing.sourceId}` : "new"} replacing={replacing} service={service} onClose={onClose} onUploaded={onUploaded} /> : null}
    </Dialog>
  );
}

function UploadForm({ replacing, service, onClose, onUploaded }: {
  replacing: KnowledgeSource | null;
  service: AdminAiKnowledgeService;
  onClose: () => void;
  onUploaded: (outcome: UploadOutcome) => void;
}) {
  const t = useTranslations("adminAiKnowledge");
  const fileInputId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const initialType: KnowledgeType = replacing && isKnowledgeType(replacing.sourceType) ? replacing.sourceType : "procedure";
  const [sourceType, setSourceType] = useState<KnowledgeType>(initialType);
  const [sourceId, setSourceId] = useState(replacing?.sourceId ?? "");
  const [title, setTitle] = useState(replacing?.title ?? "");
  const [audience, setAudience] = useState<KnowledgeAudience>(
    replacing && isAudience(replacing.audience) ? replacing.audience : defaultAudience(initialType));
  const [audienceTouched, setAudienceTouched] = useState(replacing !== null);
  const [faculties, setFaculties] = useState(replacing?.facultyIds?.join(", ") ?? "");
  const [validUntil, setValidUntil] = useState(replacing?.validUntil ? todayInVietnam(new Date(replacing.validUntil)) : "");
  const [content, setContent] = useState("");
  const [fileName, setFileName] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [failed, setFailed] = useState<{ message: string; partial: string | null } | null>(null);
  const [busy, setBusy] = useState(false);

  const bytes = utf8Bytes(content);
  const kb = (n: number) => (n / 1024).toFixed(n < 10 * 1024 ? 1 : 0);

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!KNOWLEDGE_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      setErrors((e) => ({ ...e, contentMd: t("fileType") }));
      return;
    }
    if (file.size > KNOWLEDGE_MAX_BYTES) {
      setErrors((e) => ({ ...e, contentMd: t("tooLarge", { max: kb(KNOWLEDGE_MAX_BYTES) }) }));
      return;
    }
    try {
      const text = await file.text();
      setContent(text);
      setFileName(file.name);
      setErrors((e) => ({ ...e, contentMd: undefined }));
      if (!replacing && !title.trim()) setTitle(file.name.replace(/\.[^.]+$/, "").slice(0, KNOWLEDGE_TITLE_MAX));
    } catch {
      setErrors((e) => ({ ...e, contentMd: t("fileUnreadable") }));
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const validate = (): { next: Partial<Record<Field, string>>; facultyIds: string[] | null } => {
    const next: Partial<Record<Field, string>> = {};
    const id = sourceId.trim();
    if (!SOURCE_ID_PATTERN.test(id)) next.sourceId = t("sourceIdInvalid");
    else if (sourceType === "procedure" && id.startsWith("stsv-")) next.sourceId = t("sourceIdReserved");
    const cleanTitle = title.trim().replace(/\s+/g, " ");
    if (!cleanTitle || cleanTitle.length > KNOWLEDGE_TITLE_MAX) next.title = t("titleInvalid", { max: KNOWLEDGE_TITLE_MAX });
    if (!content.trim()) next.contentMd = t("contentRequired");
    else if (bytes > KNOWLEDGE_MAX_BYTES) next.contentMd = t("tooLarge", { max: kb(KNOWLEDGE_MAX_BYTES) });
    const list = faculties.split(/[\s,]+/).map((f) => f.trim()).filter(Boolean);
    let facultyIds: string[] | null = null;
    if (list.length > 0) {
      if (list.length > KNOWLEDGE_MAX_FACULTIES || !list.every((f) => FACULTY_ID_PATTERN.test(f))) next.facultyIds = t("facultiesInvalid", { max: KNOWLEDGE_MAX_FACULTIES });
      else facultyIds = [...new Set(list)];
    }
    if (validUntil && !(new Date(endOfDay(validUntil)).getTime() > Date.now())) next.validUntil = t("validUntilPast");
    if (!reason.trim()) next.reason = t("reasonRequired");
    return { next, facultyIds };
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const { next, facultyIds } = validate();
    setErrors(next);
    setFailed(null);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    try {
      const result = await service.upload({
        sourceType, sourceId: sourceId.trim(), title: title.trim().replace(/\s+/g, " "), contentMd: content, audience,
        facultyIds, validUntil: validUntil ? endOfDay(validUntil) : null, reason: reason.trim(),
      });
      onUploaded({ kind: "done", result });
    } catch (error) {
      if (isApiError(error) && error.status === 400 && Object.keys(error.fieldErrors).length > 0) {
        // The server's own words, on the fields it names (it checks the same rules, so this is rare).
        const known: Partial<Record<Field, string>> = {};
        for (const [field, message] of Object.entries(error.fieldErrors)) {
          if (["sourceType", "sourceId", "title", "contentMd", "audience", "facultyIds", "validUntil", "reason"].includes(field)) known[field as Field] = message;
        }
        setErrors(known);
        setFailed({ message: toUserMessage(error, "load"), partial: null });
        return;
      }
      const partialDetail = isApiError(error) ? error.details.find((d) => d.code === "PARTIALLY_INDEXED") : undefined;
      const partial = partialDetail ? t("partial") : null;
      let message: string;
      if (isApiError(error) && error.status === 429) {
        message = error.retryAfterSeconds !== undefined
          ? t("quotaRetry", { seconds: Math.ceil(error.retryAfterSeconds) })
          : t("quota");
      } else if (isApiError(error) && error.status === 503) {
        message = t("embeddingUnavailable");
      } else if (isApiError(error) && error.status === 413) {
        message = t("tooLarge", { max: kb(KNOWLEDGE_MAX_BYTES) });
      } else {
        message = toUserMessage(error, "load");
      }
      setFailed({ message, partial });
      if (partialDetail) onUploaded({ kind: "partial" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4" aria-busy={busy}>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={t("type")} error={errors.sourceType} required hideRequirementBadge>
          <Select
            value={sourceType}
            disabled={replacing !== null}
            onChange={(event) => {
              const value = event.target.value;
              if (!isKnowledgeType(value)) return;
              setSourceType(value);
              if (!audienceTouched) setAudience(defaultAudience(value));
            }}
            options={KNOWLEDGE_TYPES.map((type) => ({ value: type, label: t(`types.${type}`) }))}
          />
        </FormField>
        <FormField label={t("sourceId")} hint={replacing ? t("sourceIdLocked") : t("sourceIdHint")} error={errors.sourceId} required hideRequirementBadge>
          <input
            type="text"
            value={sourceId}
            readOnly={replacing !== null}
            maxLength={100}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setSourceId(event.target.value)}
            className={cn(inputClasses, "font-mono text-[0.9375rem]", replacing ? "bg-surface-muted" : null)}
          />
        </FormField>
      </div>
      <FormField label={t("titleLabel")} error={errors.title} required hideRequirementBadge>
        <input type="text" value={title} maxLength={KNOWLEDGE_TITLE_MAX} onChange={(event) => setTitle(event.target.value)} className={inputClasses} />
      </FormField>
      <div className="flex flex-col gap-2">
        <FormField
          label={t("content")}
          hint={t("contentHint", { used: kb(bytes), max: kb(KNOWLEDGE_MAX_BYTES) })}
          error={errors.contentMd}
          required
          hideRequirementBadge
        >
          <textarea
            rows={10}
            value={content}
            spellCheck={false}
            onChange={(event) => { setContent(event.target.value); setFileName(""); }}
            className={cn(inputClasses, "h-auto resize-y py-2.5 font-mono text-sm leading-6")}
          />
        </FormField>
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileInput}
            id={fileInputId}
            type="file"
            aria-label={t("chooseFile")}
            tabIndex={-1}
            accept={[...KNOWLEDGE_FILE_EXTENSIONS, "text/plain", "text/markdown"].join(",")}
            className="sr-only"
            onChange={(event) => void pickFile(event.target.files?.[0])}
          />
          <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
            {t("chooseFile")}
          </Button>
          <span className="text-sm text-text-muted">{fileName ? t("fileLoaded", { name: fileName }) : t("fileHint")}</span>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={t("audience")} hint={t("audienceHint")} error={errors.audience} required hideRequirementBadge>
          <Select
            value={audience}
            onChange={(event) => {
              const value = event.target.value;
              if (!isAudience(value)) return;
              setAudience(value);
              setAudienceTouched(true);
            }}
            options={KNOWLEDGE_AUDIENCES.map((a) => ({ value: a, label: t(`audiences.${a}`) }))}
          />
        </FormField>
        <FormField label={t("validUntil")} hint={t("validUntilHint")} error={errors.validUntil} hideRequirementBadge>
          <input type="date" value={validUntil} min={todayInVietnam()} onChange={(event) => setValidUntil(event.target.value)} className={inputClasses} />
        </FormField>
      </div>
      <FormField label={t("faculties")} hint={t("facultiesHint")} error={errors.facultyIds} hideRequirementBadge>
        <input type="text" value={faculties} autoComplete="off" spellCheck={false} onChange={(event) => setFaculties(event.target.value)} className={inputClasses} />
      </FormField>
      <FormField label={t("reason")} hint={t("reasonHint")} error={errors.reason} required hideRequirementBadge>
        <textarea rows={2} maxLength={KNOWLEDGE_REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} className={cn(inputClasses, "h-auto resize-y py-2.5 leading-6")} />
      </FormField>
      {failed ? (
        <Alert variant="error">
          <span className="block">{failed.message}</span>
          {failed.partial ? <span className="mt-1 block">{failed.partial}</span> : null}
        </Alert>
      ) : null}
      <div className="flex flex-wrap justify-end gap-3 border-t border-divider pt-4">
        <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>{t("cancel")}</Button>
        <Button type="submit" isLoading={busy} disabled={busy}>{busy ? t("indexing") : replacing ? t("replace") : t("upload")}</Button>
      </div>
    </form>
  );
}
