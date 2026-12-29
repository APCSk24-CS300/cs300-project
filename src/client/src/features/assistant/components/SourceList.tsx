import { useTranslations } from "next-intl";
import type { AssistantSource } from "@/features/assistant/types/assistant";

const HANDBOOK_PREFIX = "Student handbook: ";

/**
 * "Sources: ..." under an answer (FR-034): the policy sections and handbook passages the answer is based on.
 * Policy sections are named in the interface language; handbook passages keep the handbook's own (Vietnamese) headings.
 */
export function SourceList({ sources }: { sources: readonly AssistantSource[] }) {
  const t = useTranslations("assistant.sources");
  if (sources.length === 0) return null;
  const labelOf = (s: AssistantSource) =>
    s.kind === "policy"
      ? t("policy", { section: s.sectionKey })
      : t("handbook", { where: s.label.startsWith(HANDBOOK_PREFIX) ? s.label.slice(HANDBOOK_PREFIX.length) : s.label });
  return (
    <div className="max-w-[85%] text-xs text-text-muted sm:max-w-[75%]">
      <p className="font-semibold">{t("title")}</p>
      <ul aria-label={t("title")} className="mt-0.5 flex list-disc flex-col gap-0.5 pl-4">
        {sources.map((s) => (
          <li key={s.kind === "policy" ? `p:${s.sectionKey}` : `h:${s.ref}`}>{labelOf(s)}</li>
        ))}
      </ul>
    </div>
  );
}
