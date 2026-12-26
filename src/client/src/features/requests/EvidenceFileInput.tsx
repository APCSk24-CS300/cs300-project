import type { ComponentProps } from "react";

/** Keep the native file input and its accessible name, but replace the browser's English button. */
export function EvidenceFileInput({ locale, ...props }: ComponentProps<"input"> & {locale:"vi"|"en"}) {
  return <div className="relative inline-flex items-center rounded-md border border-primary bg-surface px-4 py-2 text-sm font-medium text-primary focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus-ring">
    <span aria-hidden="true">{locale === "vi" ? "Thêm tệp" : "Add files"}</span>
    <input {...props} type="file" className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed" />
  </div>;
}
