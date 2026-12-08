"use client";

import { useTranslations } from "next-intl";
import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";

type Props = {
  /** What could not be shown, for example "The editor". */
  what: string;
  /** Called before the content is tried again (for example to forget a failed load). */
  onRetry?: () => void;
  children: ReactNode;
};

function Failure({ what, onRetry }: { what: string; onRetry: () => void }) {
  const t = useTranslations();
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-danger/30 bg-danger-surface px-4 py-3 text-sm text-danger">
      <span>{t("ui.notShown", { what })}</span>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {t("common.retry")}
      </Button>
    </div>
  );
}

/** Shows an error with a retry instead of a blank area when rendering (or loading a lazy part) fails. Nothing typed elsewhere is lost. */
export class RenderBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  retry = () => {
    this.props.onRetry?.();
    this.setState({ failed: false });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return <Failure what={this.props.what} onRetry={this.retry} />;
  }
}
