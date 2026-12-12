"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { TextInput } from "@/components/ui/TextInput";
import { api } from "@/libs/api-client";

const operations = ["assignment", "roster", "enroll", "correct", "publish"] as const;
type Operation = (typeof operations)[number];
const root = "/admin/training-authority";

export function TrainingAuthoritySection() {
  const t = useTranslations("trainingAuthority");
  const [operation, setOperation] = useState<Operation>("assignment");
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>();
  const [pending, setPending] = useState(false);
  const [absence, setAbsence] = useState(false);
  const needsStudent = operation === "enroll" || operation === "correct";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFeedback(undefined);
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    const id = (name: string) => encodeURIComponent(field(name));
    const reason = field("reason");
    const term = `${root}/semesters/${id("semester")}`;
    try {
      switch (operation) {
        case "assignment": {
          const path = `${root}/manager-faculties/${id("manager")}/${id("faculty")}`;
          const before = await api.get<{ data: { revision: number } }>(path);
          await api.put(path, { action: field("action"), reason, expectedRevision: before.data.revision });
          break;
        }
        case "roster":
        case "enroll":
          await api.post(`${term}/roster`, { reason, ...(needsStudent && { student: field("student") }) });
          break;
        case "correct": {
          const path = `${term}/roster/${id("student")}`;
          const before = await api.get<{ data: { revision: number } }>(path);
          await api.put(path, { faculty: absence ? null : field("faculty"), source: field("reference"), reason, expectedRevision: before.data.revision });
          break;
        }
        case "publish":
          await api.post(`${term}/policy`, { publicationRef: field("reference"), reason });
          break;
      }
      setFeedback({ text: t("saved"), error: false });
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : t("failed"), error: true });
    } finally {
      setPending(false);
    }
  }

  const input = (name: "manager" | "semester" | "faculty" | "student" | "reference" | "reason", maxLength = 128) => (
    <label className="flex flex-col gap-1">
      {t(name)}
      <TextInput name={name} required maxLength={maxLength} inputMode={name === "semester" ? "numeric" : undefined} />
    </label>
  );

  return (
    <section aria-labelledby="training-authority" className="flex max-w-xl flex-col gap-4">
      <h2 id="training-authority" className="text-xl font-semibold text-heading">{t("title")}</h2>
      <label className="flex flex-col gap-1">
        {t("operation")}
        <select disabled={pending} className="rounded border px-3 py-2" value={operation}
          onChange={(event) => {
            const next = operations.find((option) => option === event.target.value);
            if (next) { setOperation(next); setFeedback(undefined); setAbsence(false); }
          }}>
          {operations.map((option) => <option key={option} value={option}>{t(option)}</option>)}
        </select>
      </label>
      <form key={operation} onSubmit={submit}>
        <fieldset disabled={pending} className="flex flex-col gap-3">
          {operation === "assignment" ? <>
            {input("manager")}
            <label className="flex flex-col gap-1">
              {t("assignmentAction")}
              <select name="action" className="rounded border px-3 py-2">
                <option value="grant">{t("grant")}</option>
                <option value="revoke">{t("revoke")}</option>
              </select>
            </label>
          </> : input("semester", 10)}
          {needsStudent && input("student")}
          {operation === "correct" && <label className="flex items-center gap-2">
            <input type="checkbox" checked={absence} onChange={(event) => setAbsence(event.target.checked)} />
            {t("absence")}
          </label>}
          {(operation === "assignment" || (operation === "correct" && !absence)) && input("faculty")}
          {(operation === "correct" || operation === "publish") && input("reference", 500)}
          {input("reason", 500)}
          <Button type="submit" className="self-start">{t(pending ? "saving" : "submit")}</Button>
        </fieldset>
      </form>
      {feedback && <p role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
    </section>
  );
}
