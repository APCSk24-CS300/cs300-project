"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button, type ButtonVariant } from "@/components/ui/Button";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  confirmDisabled?: boolean;
  cancelLabel?: string;
  confirmVariant?: ButtonVariant;
  cancelVariant?: ButtonVariant;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Modal confirmation (native <dialog>): focus moves in, Escape cancels, focus returns on close. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  confirmDisabled = false,
  cancelLabel,
  confirmVariant = "primary",
  cancelVariant = "ghost",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const t = useTranslations("common");
  const ref = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      returnFocus.current = document.activeElement as HTMLElement | null;
      dialog.showModal();
      dialog.querySelector<HTMLButtonElement>("button")?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
      returnFocus.current?.focus();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-modal="true"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      className="motion-dialog motion-dialog-exit m-auto w-[min(92vw,28rem)] rounded-card border border-divider bg-surface p-6 text-text shadow-lg backdrop:bg-overlay/45 backdrop:backdrop-blur-[2px] sm:p-7"
    >
      <h2 id={titleId} className="text-xl font-bold text-heading">
        {title}
      </h2>
      {children ? <div className="mt-2.5 text-[0.9375rem] leading-relaxed text-text-muted">{children}</div> : null}
      <div className="mt-6 grid grid-cols-1 gap-3 border-t border-divider pt-5 sm:grid-cols-2">
        <Button variant={cancelVariant} onClick={onCancel} className="w-full rounded-xl">
          {cancelLabel ?? t("cancel")}
        </Button>
        <Button variant={confirmVariant} onClick={onConfirm} disabled={confirmDisabled} className="w-full rounded-xl">
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
