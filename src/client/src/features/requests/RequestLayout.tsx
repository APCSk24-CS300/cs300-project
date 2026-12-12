"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Select } from "@/components/ui/Select";
import { useChangeLocale } from "@/i18n/useChangeLocale";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import type { Resource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { requestMessages, type RequestsLocale } from "./messages";

export function requestsHref(suffix = "") {
  return `/student/requests${suffix}`;
}

export function RequestLayout({ title, locale, back, children }: {
  title: string; locale: RequestsLocale; back?: boolean; children: ReactNode;
}) {
  const m = requestMessages[locale];
  const change = useChangeLocale();
  return <section lang={locale} className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-2">
        {back && <Link className="text-sm font-semibold text-primary underline underline-offset-4" href={requestsHref()}>{m.requests}</Link>}
        <h1 className="text-2xl font-semibold text-heading sm:text-3xl">{title}</h1>
      </div>
      <Select aria-label={m.language} value={locale} onChange={event => change(event.target.value === "en" ? "en" : "vi")}
        options={[{ value: "vi", label: "Tiếng Việt" }, { value: "en", label: "English" }]} />
    </header>
    {children}
  </section>;
}

export function RequestResourceNotice({ resource, locale }: { resource: Resource<unknown>; locale: RequestsLocale }) {
  const m = requestMessages[locale];
  if (resource.status === "loading") return <LoadingState label={m.editing} />;
  if (resource.status === "success") return null;
  const status = isApiError(resource.error) ? resource.error.status : 0;
  const denied = [401, 403, 404].includes(status);
  return <ErrorState title={denied ? m.denied : status === 503 ? m.unavailable : m.error}
    onRetry={denied ? undefined : resource.retry} retryLabel={m.retry} />;
}
