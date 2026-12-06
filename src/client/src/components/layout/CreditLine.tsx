import { BRANDING } from "@/config/branding";
import { cn } from "@/libs/cn";

/** The group credit in a footer. Left out of print. */
export function CreditLine({ className }: { className?: string }) {
  return <p className={cn("print:hidden", className)}>{BRANDING.creditLine}</p>;
}
