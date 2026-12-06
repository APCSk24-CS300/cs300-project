import Image from "next/image";
import { BRANDING } from "@/config/branding";
import { cn } from "@/libs/cn";

/** The university's logo. It is drawn for a light background, so it keeps a light plate in every theme. */
export function SchoolLogo({ className }: { className?: string }) {
  const { logo } = BRANDING.school;
  return (
    <span className={cn("inline-flex shrink-0 rounded-lg bg-on-primary p-1", className)}>
      <Image src={logo.src} alt={logo.alt} width={logo.width} height={logo.height} className="h-9 w-auto" />
    </span>
  );
}
