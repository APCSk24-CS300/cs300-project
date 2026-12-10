import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ProgressSignal } from "@/components/ui/progress/ProgressSignal";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/libs/cn";

/** Route-level placeholders used by `loading.tsx`. Each follows the layout of its page to avoid layout shift. */
type SkeletonName = "page" | "dashboard" | "services" | "list" | "profile" | "form" | "details" | "cards" | "reports" | "assistant" | "activity";

function PageFrame({ name, children, className }: { name: SkeletonName; children: ReactNode; className?: string }) {
  const t = useTranslations("ui.skeleton");
  return (
    <div role="status" aria-busy="true" className={cn("flex flex-col gap-6", className)}>
      <span className="sr-only">{t(name)}</span>
      <ProgressSignal />
      {children}
    </div>
  );
}

function HeaderBlock({ actions = false }: { actions?: boolean }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <Skeleton className="h-9 w-56 max-w-full sm:h-10" />
        <Skeleton className="mt-2.5 h-5 w-80 max-w-full" />
      </div>
      {actions ? <Skeleton className="h-11 w-40 rounded-pill" /> : null}
    </div>
  );
}

const panel = "rounded-2xl border border-divider bg-surface shadow-xs";

function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn(panel, className)}>{children}</div>;
}

export function GenericPageSkeleton() {
  return (
    <PageFrame name="page">
      <HeaderBlock />
      <Card className="flex flex-col gap-4 p-6">
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-2/3" />
      </Card>
    </PageFrame>
  );
}

export function DashboardSkeleton({ insights = false }: { insights?: boolean }) {
  return (
    <PageFrame name="dashboard">
      <HeaderBlock actions={insights} />
      <Card className="flex flex-wrap items-center gap-4 px-5 py-3.5">
        <Skeleton className="size-11 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-52 max-w-full" />
        </div>
      </Card>
      {insights ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="p-5">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-4 h-9 w-16" />
              <Skeleton className="mt-2 h-4 w-3/4" />
            </Card>
          ))}
        </div>
      ) : null}
      <div>
        <Skeleton className="mb-3.5 h-7 w-32" />
        <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="min-h-40 p-5">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="mt-3 h-4 w-full" />
              <Skeleton className="mt-2 h-4 w-4/5" />
            </Card>
          ))}
        </div>
      </div>
      <div>
        <Skeleton className="mb-4 h-7 w-32" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-18 rounded-2xl" />
          ))}
        </div>
      </div>
    </PageFrame>
  );
}

export function ServicesPageSkeleton() {
  return (
    <PageFrame name="services">
      <HeaderBlock />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-[76px] rounded-2xl" />
        ))}
      </div>
    </PageFrame>
  );
}

export function TablePageSkeleton({ filters = false }: { filters?: boolean }) {
  return (
    <PageFrame name="list">
      <HeaderBlock actions />
      {filters ? (
        <div className="grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 rounded-2xl" />
          ))}
        </div>
      ) : null}
      <Card className="overflow-hidden">
        <Skeleton className="h-12 rounded-none" />
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-t border-divider px-5 py-4">
            <Skeleton className="h-5 w-1/4" />
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="ml-auto h-5 w-20" />
          </div>
        ))}
      </Card>
    </PageFrame>
  );
}

export function ProfilePageSkeleton() {
  return (
    <PageFrame name="profile">
      <HeaderBlock />
      <div className="flex items-center gap-5 rounded-card bg-surface p-6 shadow-card sm:p-8">
        <Skeleton className="size-20 rounded-full" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-6 w-48 max-w-full" />
          <Skeleton className="h-4 w-56 max-w-full" />
        </div>
      </div>
      <div className="grid gap-4 rounded-card bg-surface p-6 shadow-card sm:grid-cols-2 sm:p-8">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16" />
        ))}
      </div>
    </PageFrame>
  );
}

export function FormPageSkeleton({ fields = 3 }: { fields?: number }) {
  return (
    <PageFrame name="form">
      <HeaderBlock />
      <div className="flex max-w-2xl flex-col gap-5 rounded-card bg-surface p-6 shadow-card sm:p-8">
        {Array.from({ length: fields }, (_, i) => (
          <div key={i}>
            <Skeleton className="h-4 w-32" />
            <Skeleton className="mt-2 h-12 rounded-2xl" />
          </div>
        ))}
        <Skeleton className="h-11 w-40 rounded-pill" />
      </div>
    </PageFrame>
  );
}

export function DetailPageSkeleton() {
  return (
    <PageFrame name="details">
      <HeaderBlock />
      <div className="flex gap-3 border-b border-divider pb-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-6 w-24" />
        ))}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
        <Card className="flex flex-col gap-4 p-6">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="mt-2 h-40" />
        </Card>
        <Card className="flex flex-col gap-4 p-6">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-11 rounded-pill" />
        </Card>
      </div>
    </PageFrame>
  );
}

/**
 * The activity page (hero, overlapping facts strip, body and registration card). It uses the same `detail` container breakpoint as the
 * page, so the placeholder and the page share one layout.
 */
export function ActivityDetailSkeleton() {
  return (
    <PageFrame name="activity" className="@container/detail mx-auto w-full max-w-[65rem]">
      <div>
        <div className="hidden pb-4 @4xl/detail:block">
          <Skeleton className="h-10 w-36 rounded-pill" />
        </div>
        <div className="-mx-4 h-52 bg-skeleton sm:-mx-6 lg:mx-0 lg:rounded-t-[22px] @4xl/detail:h-64 @4xl/detail:rounded-t-[28px]" />
        <div className={cn(panel, "relative -mt-10 flex flex-col gap-4 p-4 @4xl/detail:mx-6 @4xl/detail:-mt-14 @4xl/detail:flex-row @4xl/detail:p-6")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex flex-1 items-center gap-3">
              <Skeleton className="size-11 shrink-0" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-5 w-3/4" />
              </div>
            </div>
          ))}
        </div>
        <div className="mt-6 grid items-start gap-6 @4xl/detail:grid-cols-[minmax(0,1fr)_340px]">
          <Card className="flex flex-col gap-4 p-6">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="mt-2 h-32" />
          </Card>
          <Card className="hidden flex-col gap-4 p-6 @4xl/detail:flex">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-11 w-1/2" />
            <Skeleton className="h-2 w-full" />
            <Skeleton className="h-13 w-full" />
          </Card>
        </div>
      </div>
    </PageFrame>
  );
}

export function CardGridPageSkeleton({ filters = false }: { filters?: boolean }) {
  return (
    <PageFrame name="cards">
      <HeaderBlock />
      {filters ? <Skeleton className="h-28 rounded-card" /> : null}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-64 rounded-card" />
        ))}
      </div>
    </PageFrame>
  );
}

export function ReportsPageSkeleton() {
  return (
    <PageFrame name="reports">
      <HeaderBlock />
      <Card className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-12 rounded-2xl" />
        ))}
      </Card>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-64 rounded-2xl" />
    </PageFrame>
  );
}

export function ChatPageSkeleton() {
  return (
    <PageFrame name="assistant">
      <HeaderBlock />
      <Card className="flex flex-col gap-4 p-4 sm:p-6">
        <Skeleton className="h-16 w-3/5 rounded-2xl" />
        <Skeleton className="ml-auto h-12 w-2/5 rounded-2xl" />
        <Skeleton className="h-24 w-3/4 rounded-2xl" />
        <Skeleton className="mt-8 h-14 rounded-2xl" />
      </Card>
    </PageFrame>
  );
}
