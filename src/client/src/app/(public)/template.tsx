import type { ReactNode } from "react";
import { RouteProgressBar } from "@/components/ui/progress/RouteProgressBar";

/** Public pages fade in when they are entered. Opacity only, so the fixed site header is not displaced. */
export default function PublicTemplate({ children }: { children: ReactNode }) {
  return (
    <>
      <RouteProgressBar />
      <div className="animate-fade-in">{children}</div>
    </>
  );
}
