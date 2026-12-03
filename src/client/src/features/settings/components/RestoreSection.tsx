import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { resetPreferences } from "../store";
import { SettingsSection } from "./SettingsSection";

export function RestoreSection({ onRestored }: { onRestored: (message: string) => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <SettingsSection id="restore" title="Restore defaults" description="Puts every setting on this page back to how it started.">
      <Button variant="outline" className="w-fit" onClick={() => setAsking(true)}>
        Restore defaults
      </Button>
      <ConfirmDialog
        open={asking}
        title="Restore default settings?"
        confirmLabel="Restore"
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          resetPreferences();
          onRestored("Default settings restored.");
        }}
      >
        Theme, text size, motion, density and first day of week return to their defaults in this browser. You stay signed in.
      </ConfirmDialog>
    </SettingsSection>
  );
}
