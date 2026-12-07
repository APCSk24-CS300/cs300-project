import { useTranslations } from "next-intl";
import { useState } from "react";
import { msg } from "@/i18n/message";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { resetPreferences } from "../store";
import { SettingsSection } from "./SettingsSection";

export function RestoreSection({ onRestored }: { onRestored: (message: string) => void }) {
  const [asking, setAsking] = useState(false);
  const t = useTranslations("settings");
  return (
    <SettingsSection id="restore" title={t("sections.restore")} description={t("restore.description")}>
      <Button variant="outline" className="w-fit" onClick={() => setAsking(true)}>
        {t("restore.button")}
      </Button>
      <ConfirmDialog
        open={asking}
        title={t("restore.dialogTitle")}
        confirmLabel={t("restore.confirm")}
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          resetPreferences();
          onRestored(msg("settings.restore.done"));
        }}
      >
        {t("restore.body")}
      </ConfirmDialog>
    </SettingsSection>
  );
}
