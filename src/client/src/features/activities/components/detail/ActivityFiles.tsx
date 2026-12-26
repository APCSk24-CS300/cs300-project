"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { CARD_HEADING, DetailCard } from "./ActivityAbout";

export interface ActivityFile {
  id: string;
  name: string;
  sizeBytes: number;
}

export function ActivityFiles({ files, onDownload }: { files: ActivityFile[] | null; onDownload?: (file: ActivityFile) => void }) {
  const t = useTranslations("activities.detail");
  return (
    <DetailCard>
      <h2 className={CARD_HEADING}>{t("files")}</h2>
      {files === null ? (
        <p className="m-0 rounded-lg border border-dashed border-divider px-4 py-3 text-sm text-text-muted">{t("filesUnsaved")}</p>
      ) : files.length === 0 ? (
        <p className="m-0 text-sm text-text-muted">{t("noFiles")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {files.map((file) => (
            <li key={file.id} className="flex flex-wrap items-center justify-between gap-3 text-[0.9375rem] text-text">
              <span className="min-w-0">
                <span className="font-medium break-all">{file.name}</span>{" "}
                <span className="text-sm text-text-muted">{`${Math.max(1, Math.round(file.sizeBytes / 1024))} KB`}</span>
              </span>
              <Button variant="outline" size="sm" disabled={!onDownload} onClick={() => onDownload?.(file)} aria-label={t("downloadName", { name: file.name })}>
                {t("download")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </DetailCard>
  );
}
