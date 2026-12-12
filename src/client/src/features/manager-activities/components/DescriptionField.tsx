"use client";

import { useMessage } from "@/i18n/useMessage";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { useController, useWatch, type Control } from "react-hook-form";
import { RenderBoundary } from "@/components/ui/RenderBoundary";
import { RichTextEditor } from "@/components/ui/RichTextEditor";
import { RichTextSource } from "@/components/ui/RichTextSource";
import { RichTextView, type ImageLoader } from "@/components/ui/RichTextView";
import { ActivityDetailLayout } from "@/features/activities/components/ActivityDetailLayout";
import type { ActivityFormValues } from "@/features/manager-activities/mappers/activity-form";
import { toPreviewModel, translatePreview, type PreviewLookups } from "@/features/manager-activities/mappers/activity-preview";
import type { ActivityAttachment } from "@/features/manager-activities/types/manager-activities";
import { cn } from "@/libs/cn";
import { isBlankDoc } from "@/libs/rich-document";

type TabId = "write" | "preview" | "page" | "source";

type Props = {
  control: Control<ActivityFormValues>;
  lookups: PreviewLookups;
  readOnly: boolean;
  disabled: boolean;
  hint: string;
  error?: string;
  loadImage?: ImageLoader;
  onUploadImage?: (file: File) => Promise<{ attachmentId: string; alt?: string }>;
  imageCount: number;
  maxImages: number;
  /** The files of the saved activity; null while the activity is not saved. */
  files: ActivityAttachment[] | null;
};

type ViewProps = Pick<Props, "loadImage"> & { missingImageLabel: string };

function DescriptionPreview({ control, loadImage, missingImageLabel }: ViewProps & Pick<Props, "control">) {
  const t = useTranslations("managerActivities.description");
  const doc = useWatch({ control, name: "descriptionDoc" });
  if (isBlankDoc(doc)) return <p className="text-sm text-text-muted">{t("nothingToPreview")}</p>;
  return <RichTextView doc={doc} loadImage={loadImage} missingImageLabel={missingImageLabel} />;
}

function PagePreview({ control, lookups, files, loadImage, missingImageLabel }: ViewProps & Pick<Props, "control" | "lookups" | "files">) {
  const values = useWatch({ control }) as ActivityFormValues;
  const tm = useMessage();
  const locale = useLocale();
  return <ActivityDetailLayout activity={translatePreview(toPreviewModel(values, lookups, files, locale), tm)} loadImage={loadImage} missingImageLabel={missingImageLabel} />;
}

function SourceView({ control }: Pick<Props, "control">) {
  const t = useTranslations("managerActivities.description");
  const doc = useWatch({ control, name: "descriptionDoc" });
  if (isBlankDoc(doc)) return <p className="text-sm text-text-muted">{t("nothingToShow")}</p>;
  return <RichTextSource doc={doc!} />;
}

/**
 * The description of an activity: writing, the two previews and the read-only HTML source. The editor stays mounted behind the other tabs, so
 * the cursor history is kept. A preview reads the unsaved form; it saves nothing and asks the server only for images already saved.
 */
export function DescriptionField(props: Props) {
  const t = useTranslations("managerActivities.description");
  const tm = useMessage();
  const { control, readOnly, disabled, hint, error, loadImage } = props;
  const [tab, setTab] = useState<TabId>("write");
  const base = useId();
  const { field } = useController({ control, name: "descriptionDoc" });
  const missingImageLabel = props.files === null ? t("imageNotSaved") : t("imageMissing");
  const tabs: { id: TabId; label: string }[] = [
    { id: "write", label: readOnly ? t("label") : t("write") },
    ...(readOnly ? [] : [{ id: "preview" as const, label: t("previewDescription") }]),
    { id: "page", label: t("previewPage") },
    { id: "source", label: t("source") },
  ];

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = (tabs.findIndex((item) => item.id === tab) + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    setTab(tabs[next]!.id);
    event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  }

  const panel = (id: TabId, children: ReactNode) => (
    <div role="tabpanel" id={`${base}-panel-${id}`} aria-labelledby={`${base}-tab-${id}`} hidden={tab !== id}>
      {children}
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <span className="text-[0.9375rem] font-semibold text-heading">{t("label")}</span>
        <div role="tablist" aria-label={t("views")} onKeyDown={onKeyDown} className="flex flex-wrap gap-1">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`${base}-tab-${item.id}`}
              aria-selected={tab === item.id}
              aria-controls={`${base}-panel-${item.id}`}
              tabIndex={tab === item.id ? 0 : -1}
              onClick={() => setTab(item.id)}
              className={cn("min-h-8 rounded-md px-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring", tab === item.id ? "bg-info-surface text-primary" : "text-text-muted hover:text-heading")}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {panel(
        "write",
        readOnly ? (
          field.value ? <RichTextView doc={field.value} loadImage={loadImage} /> : <p className="text-sm text-text-muted">{t("empty")}</p>
        ) : (
          <RichTextEditor value={field.value} onChange={field.onChange} label={t("label")} disabled={disabled} invalid={Boolean(error)} loadImage={loadImage} onUploadImage={props.onUploadImage} imageCount={props.imageCount} maxImages={props.maxImages} />
        ),
      )}
      {readOnly ? null : panel("preview", tab === "preview" ? <RenderBoundary what={t("thePreview")}><DescriptionPreview control={control} loadImage={loadImage} missingImageLabel={missingImageLabel} /></RenderBoundary> : null)}
      {panel("page", tab === "page" ? <RenderBoundary what={t("thePreview")}><PagePreview control={control} lookups={props.lookups} files={props.files} loadImage={loadImage} missingImageLabel={missingImageLabel} /></RenderBoundary> : null)}
      {panel("source", tab === "source" ? <RenderBoundary what={t("theSource")}><SourceView control={control} /></RenderBoundary> : null)}

      <p className="text-sm text-text-muted">{hint}</p>
      {error ? <p className="text-sm text-danger">{tm(error)}</p> : null}
    </div>
  );
}
