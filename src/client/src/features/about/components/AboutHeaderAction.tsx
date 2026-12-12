"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/hooks/useAuth";
import { getDashboardPath } from "@/libs/navigation";

/**
 * The header action of the About page. Signed-in users reach /about from the app's footer,
 * so they get a way back to their dashboard instead of a "Log In" button (issue #163).
 */
export function AboutHeaderAction() {
  const tShell = useTranslations("shell");
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <span role="status" aria-label={tShell("checkingSignIn")} className="inline-flex h-11 w-24 items-center justify-center">
        <Skeleton className="h-9 w-24 rounded-pill" />
      </span>
    );
  }

  if (isAuthenticated && user) {
    return (
      <Button href={getDashboardPath(user.role)} size="sm">
        {tShell("goToDashboard")}
      </Button>
    );
  }

  return (
    <Button href="/login" size="sm">
      {tShell("logIn")}
    </Button>
  );
}
