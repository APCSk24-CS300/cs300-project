"use client";

import { msg } from "@/i18n/message";
import { useMessage } from "@/i18n/useMessage";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CopyField } from "@/components/ui/CopyField";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { LoadingState } from "@/components/ui/LoadingState";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { TextInput } from "@/components/ui/TextInput";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import { ROLE_CODES, ROLE_LABEL, type RoleCode } from "@/libs/roles";
import { ChangeErrors, useChange, useReason } from "@/features/admin-users/components/ChangeFeedback";
import { AccountPermissionsSection } from "@/features/admin-users/components/AccountPermissionsSection";
import { RoleSetReview } from "@/features/admin-users/components/RoleSetReview";
import { useAccount } from "@/features/admin-users/hooks/useAccount";
import { adminUsersService } from "@/features/admin-users/services/admin-users.service";
import type { AccountDetails } from "@/features/admin-users/types/admin-users";

const dateFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm font-medium text-text-muted">{label}</dt>
      <dd className="mt-0.5 text-base text-heading">{children}</dd>
    </div>
  );
}

interface SectionProps {
  account: AccountDetails;
  /** Replaces the shown account with the saved one. */
  onSaved: (account: AccountDetails, message: string) => void;
  /** Reloads the latest account after a conflict (412) or a failure that needs the latest values. */
  onConflict: () => void;
}

function EditDetailsSection({ account, onSaved, onConflict }: SectionProps) {
  const t = useTranslations("adminUsers.details");
  const [fullName, setFullName] = useState(account.fullName);
  const [phone, setPhone] = useState(account.phoneNumber ?? "");
  const reason = useReason();
  const change = useChange(onConflict);
  const nameError = !fullName.trim() ? t("enterName") : undefined;
  const unchanged = fullName.trim() === account.fullName && phone.trim() === (account.phoneNumber ?? "");

  async function submit(event: FormEvent) {
    event.preventDefault();
    reason.setTouched(true);
    if (nameError || !reason.valid || unchanged) return;
    const saved = await change.run(() =>
      adminUsersService.updateUser(account.id, { fullName, phoneNumber: phone.trim() || null, reason: reason.reason }, account.version),
    );
    if (saved) {
      reason.reset();
      onSaved(saved, msg("adminUsers.details.saved"));
    }
  }

  return (
    <SurfaceCard className="p-6">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4" aria-label={t("editTitle")}>
        <h2 className="text-lg font-semibold text-heading">{t("editTitle")}</h2>
        <FormField label={t("fullName")} size="comfortable" required error={nameError}>
          <TextInput value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </FormField>
        <FormField label={t("phone")} size="comfortable">
          <TextInput value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
        </FormField>
        <FormField label={t("reason")} size="comfortable" required error={reason.error}>
          <TextInput value={reason.reason} onChange={(e) => reason.setReason(e.target.value)} onBlur={() => reason.setTouched(true)} />
        </FormField>
        <ChangeErrors change={change} />
        <div>
          <Button type="submit" isLoading={change.pending} disabled={unchanged}>
            {t("save")}
          </Button>
        </div>
      </form>
    </SurfaceCard>
  );
}

function ChangeRoleSection({ account, onSaved, onConflict }: SectionProps) {
  const t = useTranslations("adminUsers.details");
  const tRoot = useTranslations();
  const [role, setRole] = useState<RoleCode | "">(account.role ?? "");
  // The reviewed set of the new role; choosing another role starts again from its default.
  const [selection, setSelection] = useState<{ role: RoleCode; ids: string[] } | null>(null);
  const permissionIds = selection && selection.role === role ? selection.ids : null;
  const [confirming, setConfirming] = useState(false);
  const reason = useReason();
  const change = useChange(onConflict);
  const unchanged = role === "" || role === account.role;

  function review(event: FormEvent) {
    event.preventDefault();
    reason.setTouched(true);
    if (!reason.valid || unchanged || !permissionIds) return;
    setConfirming(true);
  }

  async function confirm() {
    setConfirming(false);
    if (role === "" || !permissionIds) return;
    const saved = await change.run(() => adminUsersService.changeRole(account.id, role, reason.reason, account.version, permissionIds));
    if (saved) {
      reason.reset();
      onSaved(saved, msg("adminUsers.details.roleChanged", { role: msg(ROLE_LABEL[saved.role ?? role]) }));
    }
  }

  return (
    <SurfaceCard className="p-6">
      <form onSubmit={review} noValidate className="flex flex-col gap-4" aria-label={t("changeRole")}>
        <h2 className="text-lg font-semibold text-heading">{t("changeRole")}</h2>
        <p className="text-sm text-text-muted">{t("oneRole")}</p>
        <FormField label={t("role")} size="comfortable" required>
          <Select options={ROLE_CODES.map((code) => ({ value: code, label: tRoot(ROLE_LABEL[code]) }))} value={role} onChange={(e) => setRole(e.target.value as RoleCode)} />
        </FormField>
        {!unchanged ? (
          <RoleSetReview
            key={role}
            role={role}
            selected={permissionIds}
            onChange={(ids) => setSelection({ role, ids })}
            disabled={change.pending}
          />
        ) : null}
        <FormField label={t("reason")} size="comfortable" required error={reason.error}>
          <TextInput value={reason.reason} onChange={(e) => reason.setReason(e.target.value)} onBlur={() => reason.setTouched(true)} />
        </FormField>
        <ChangeErrors change={change} />
        <div>
          <Button type="submit" isLoading={change.pending} disabled={unchanged || permissionIds === null}>
            {t("reviewRole")}
          </Button>
        </div>
      </form>
      <ConfirmDialog open={confirming} title={t("roleQuestion")} confirmLabel={t("changeRole")} onConfirm={confirm} onCancel={() => setConfirming(false)}>
        {t("roleBody", { name: account.fullName, from: account.role ? tRoot(ROLE_LABEL[account.role]) : t("noRole"), to: role ? tRoot(ROLE_LABEL[role]) : "", count: String(permissionIds?.length ?? 0) })}
      </ConfirmDialog>
    </SurfaceCard>
  );
}

/** Recovery after a lost import confirmation: a new temporary password, shown once. */
function ReissueSection({ account, onConflict }: Pick<SectionProps, "account" | "onConflict">) {
  const t = useTranslations("adminUsers.details");
  const [confirming, setConfirming] = useState(false);
  const [issued, setIssued] = useState<string | null>(null);
  const reason = useReason();
  const change = useChange(onConflict);

  function review(event: FormEvent) {
    event.preventDefault();
    reason.setTouched(true);
    if (!reason.valid) return;
    setConfirming(true);
  }

  async function confirm() {
    setConfirming(false);
    const password = await change.run(() => adminUsersService.reissueTemporaryPassword(account.id, reason.reason));
    if (password) {
      reason.reset();
      setIssued(password);
    }
  }

  return (
    <SurfaceCard className="p-6">
      <form onSubmit={review} noValidate className="flex flex-col gap-4" aria-label={t("reissueTitle")}>
        <h2 className="text-lg font-semibold text-heading">{t("reissueTitle")}</h2>
        <p className="text-sm text-text-muted">
          {t("reissueHelp")}
        </p>
        <FormField label={t("reason")} size="comfortable" required error={reason.error}>
          <TextInput value={reason.reason} onChange={(e) => reason.setReason(e.target.value)} onBlur={() => reason.setTouched(true)} />
        </FormField>
        <ChangeErrors change={change} />
        {issued ? (
          <div className="flex flex-col gap-2">
            <Alert variant="success">{t("issued")}</Alert>
            <CopyField label={t("temporaryPassword")} value={issued} />
          </div>
        ) : null}
        <div>
          <Button type="submit" variant="outline" isLoading={change.pending} disabled={account.status !== "active"}>
            {t("reviewIssue")}
          </Button>
          {account.status !== "active" ? <p className="mt-2 text-sm text-text-muted">{t("enableFirst")}</p> : null}
        </div>
      </form>
      <ConfirmDialog open={confirming} title={t("issueQuestion")} confirmLabel={t("issueConfirm")} onConfirm={confirm} onCancel={() => setConfirming(false)}>
        {t("issueBody", { name: account.fullName })}
      </ConfirmDialog>
    </SurfaceCard>
  );
}

function StatusSection({ account, onSaved, onConflict }: SectionProps) {
  const t = useTranslations("adminUsers.details");
  const [confirming, setConfirming] = useState(false);
  const reason = useReason();
  const change = useChange(onConflict);
  const disabling = account.status === "active";

  function review(event: FormEvent) {
    event.preventDefault();
    reason.setTouched(true);
    if (!reason.valid) return;
    setConfirming(true);
  }

  async function confirm() {
    setConfirming(false);
    const next = disabling ? "inactive" : "active";
    const saved = await change.run(() => adminUsersService.changeStatus(account.id, next, reason.reason, account.version));
    if (saved) {
      reason.reset();
      onSaved(saved, disabling ? msg("adminUsers.details.disabled") : msg("adminUsers.details.enabled"));
    }
  }

  return (
    <SurfaceCard className="p-6">
      <form onSubmit={review} noValidate className="flex flex-col gap-4" aria-label={disabling ? t("disableTitle") : t("enableTitle")}>
        <h2 className="text-lg font-semibold text-heading">{disabling ? t("disableTitle") : t("enableTitle")}</h2>
        <p className="text-sm text-text-muted">
          {disabling ? t("disableHelp") : t("enableHelp")}
        </p>
        <FormField label={t("reason")} size="comfortable" required error={reason.error}>
          <TextInput value={reason.reason} onChange={(e) => reason.setReason(e.target.value)} onBlur={() => reason.setTouched(true)} />
        </FormField>
        <ChangeErrors change={change} />
        <div>
          <Button type="submit" variant={disabling ? "danger" : "primary"} isLoading={change.pending}>
            {disabling ? t("reviewDisable") : t("reviewEnable")}
          </Button>
        </div>
      </form>
      <ConfirmDialog
        open={confirming}
        title={disabling ? t("disableQuestion") : t("enableQuestion")}
        confirmLabel={disabling ? t("disable") : t("enable")}
        confirmVariant={disabling ? "danger" : "primary"}
        onConfirm={confirm}
        onCancel={() => setConfirming(false)}
      >
        {account.fullName} ({account.email}).
      </ConfirmDialog>
    </SurfaceCard>
  );
}

/** UC-29 steps 2-8 for one account: details, edit, change role, enable or disable. */
export function AccountDetailsView({ userId }: { userId: string }) {
  const tm = useMessage();
  const t = useTranslations("adminUsers.details");
  const tRoot = useTranslations();
  const resource = useAccount(userId);
  const [saved, setSaved] = useState<{ account: AccountDetails; message: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (resource.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;
  if (resource.status === "loading") return <LoadingState />;
  if (resource.status === "error" || !resource.data) {
    const notFound = isApiError(resource.error) && resource.error.code === "NOT_FOUND";
    return (
      <ErrorState
        title={notFound ? t("notFound") : t("loadFailed")}
        description={toUserMessage(resource.error, "load")}
        onRetry={notFound ? undefined : resource.retry}
      />
    );
  }

  // A saved account replaces the loaded one until the resource is reloaded (the latest version is needed for If-Match).
  const account = saved && saved.account.id === resource.data.id && saved.account.version > resource.data.version ? saved.account : resource.data;
  const sectionProps: SectionProps = {
    account,
    onSaved: (next, message) => {
      setNotice(null);
      setSaved({ account: next, message });
    },
    onConflict: () => {
      setSaved(null);
      resource.retry();
    },
  };

  return (
    <div className="flex flex-col gap-6">
      {saved || notice ? <Alert variant="success">{tm(saved?.message ?? notice)}</Alert> : null}
      <SurfaceCard className="p-6">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-semibold text-heading">{account.fullName}</h2>
          <StatusBadge status={account.status} />
        </div>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <Detail label={t("email")}>{account.email}</Detail>
          <Detail label={t("role")}>{account.role ? tRoot(ROLE_LABEL[account.role]) : t("noValidRole")}</Detail>
          <Detail label={t("studentNumber")}>{account.studentNumber ?? "—"}</Detail>
          <Detail label={t("faculty")}>{account.faculty?.name ?? "—"}</Detail>
          <Detail label={t("phone")}>{account.phoneNumber ?? "—"}</Detail>
          <Detail label={t("created")}>{dateFormat.format(account.createdAt)}</Detail>
        </dl>
      </SurfaceCard>
      <AccountPermissionsSection
        key={`permissions-${account.version}`}
        account={account}
        onSaved={(message) => {
          // The account has a new version now: load it again for the other sections.
          setSaved(null);
          setNotice(message);
          resource.retry();
        }}
        onConflict={sectionProps.onConflict}
      />
      <EditDetailsSection key={`edit-${account.version}`} {...sectionProps} />
      <ChangeRoleSection key={`role-${account.version}`} {...sectionProps} />
      <StatusSection key={`status-${account.version}`} {...sectionProps} />
      <ReissueSection account={account} onConflict={sectionProps.onConflict} />
    </div>
  );
}
