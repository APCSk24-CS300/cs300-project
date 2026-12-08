"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";

type Props = {
  open: boolean;
  /** Keep editing (also Escape). */
  onStay: () => void;
  /** Throw the changes away and go on. */
  onLeave: () => void;
};

/** "You have unsaved changes": Continue editing (default) or Cancel the changes and leave. */
export function UnsavedChangesDialog({ open, onStay, onLeave }: Props) {
  const t = useTranslations("ui");
  return (
    <Dialog open={open} title={t("unsavedTitle")} description={t("unsavedBody")} onClose={onStay} className="w-[min(92vw,28rem)]">
      <div className="flex flex-wrap justify-end gap-3 border-t border-divider pt-4">
        <Button type="button" variant="ghost" onClick={onLeave}>
          {t("unsavedLeave")}
        </Button>
        <Button type="button" onClick={onStay}>
          {t("unsavedStay")}
        </Button>
      </div>
    </Dialog>
  );
}
