import { Accordion } from "@/components/ui/Accordion";

/** "Extra information": the facts built on the client from the detail response (there is no extraInformation field in the API). */
export function ExtraInfoAccordion({ title, facts, defaultOpen = false }: { title: string; facts: { label: string; value: string }[]; defaultOpen?: boolean }) {
  if (facts.length === 0) return null;
  return (
    <Accordion
      title={title}
      defaultOpen={defaultOpen}
      className="rounded-[22px] border border-divider bg-surface px-5 py-2.5 @4xl/detail:px-7.5 @4xl/detail:py-3.5"
      headingClassName="text-[1.0625rem] font-extrabold text-heading @4xl/detail:text-[1.125rem]"
    >
      <dl className="m-0 grid gap-3 pt-2 pb-3 sm:grid-cols-2">
        {facts.map((fact) => (
          <div key={fact.label} className="min-w-0 rounded-xl border border-divider bg-background px-4 py-3">
            <dt className="text-xs font-semibold text-text-muted">{fact.label}</dt>
            <dd className="m-0 mt-1 text-sm leading-relaxed font-semibold break-words text-heading">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </Accordion>
  );
}
