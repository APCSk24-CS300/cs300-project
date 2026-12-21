"use client";

import { useEffect, useState } from "react";
import { adminReferenceService } from "@/features/admin-reference/services/admin-reference.service";
import type { ReferenceItem, ReferenceResource } from "@/features/admin-reference/types/admin-reference";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";

const tabs: { resource: ReferenceResource; label: string }[] = [
  { resource: "programs", label: "Programs" },
  { resource: "academic-years", label: "Academic years" },
  { resource: "term-calendars", label: "Term calendars" },
  { resource: "terms", label: "Semesters / terms" },
  { resource: "campuses", label: "Campuses" },
  { resource: "buildings", label: "Buildings" },
  { resource: "rooms", label: "Rooms" },
  { resource: "organizations", label: "Organizations" },
];

function label(item: ReferenceItem): string {
  return item.nameEn || item.nameVi || item.name || item.code || item.id || "Unnamed";
}

export function AdminReferenceData() {
  const [resource, setResource] = useState<ReferenceResource>("campuses");
  const [items, setItems] = useState<ReferenceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [parentId, setParentId] = useState("");
  const [parents, setParents] = useState<ReferenceItem[]>([]);

  async function load() {
    setLoading(true); setError(null);
    try { setItems(await adminReferenceService.list(resource, (resource === "buildings" || resource === "rooms") ? parentId : undefined)); } catch (cause) { setError(cause); } finally { setLoading(false); }
  }

  useEffect(() => { setParentId(""); void load(); }, [resource]);
  useEffect(() => {
    const parentResource = resource === "buildings" ? "campuses" : resource === "rooms" ? "buildings" : null;
    if (!parentResource) { setParents([]); return; }
    void adminReferenceService.list(parentResource).then(setParents).catch(() => setParents([]));
  }, [resource]);
  useEffect(() => { if (resource === "buildings" || resource === "rooms") void load(); }, [parentId]);

  async function create() {
    setSaving(true); setError(null);
    try {
      const body = resource === "organizations" ? { code, name, nameEn: name, type: "club" } : resource === "programs" ? { code, nameEn: name, nameVi: name, programGroup: "dai_tra" } : resource === "buildings" ? { campusId: parentId, code, nameEn: name, nameVi: name } : resource === "rooms" ? { buildingId: parentId, code, nameEn: name, nameVi: name, type: "classroom" } : { code, nameEn: name, nameVi: name };
      const created = await adminReferenceService.create(resource, body);
      setItems((current) => [...current, created]); setCode(""); setName("");
    } catch (cause) { setError(cause); } finally { setSaving(false); }
  }

  return (
    <section className="flex flex-col gap-5" aria-label="Reference data configuration">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Reference data types">
        {tabs.map((tab) => <Button key={tab.resource} type="button" variant={resource === tab.resource ? "primary" : "outline"} size="sm" onClick={() => setResource(tab.resource)}>{tab.label}</Button>)}
      </div>
      <div className="rounded-xl border border-divider bg-surface p-5">
        <h2 className="text-lg font-semibold text-heading">{tabs.find((tab) => tab.resource === resource)?.label}</h2>
        {(resource === "buildings" || resource === "rooms") ? <select className="mt-4 rounded-lg border border-divider bg-surface px-3 py-2" value={parentId} onChange={(event) => setParentId(event.target.value)} required><option value="">Choose parent</option>{parents.map((item) => <option key={item.id} value={item.id}>{label(item)}</option>)}</select> : null}
        <form className="mt-4 grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)_auto]" onSubmit={(event) => { event.preventDefault(); void create(); }}>
          <input className="rounded-lg border border-divider bg-surface px-3 py-2" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Code" required />
          <input className="rounded-lg border border-divider bg-surface px-3 py-2" value={name} onChange={(event) => setName(event.target.value)} placeholder="Name" required />
          <Button type="submit" disabled={saving}>{saving ? "Saving..." : "Add"}</Button>
        </form>
      </div>
      {loading ? <LoadingState label="Loading reference data" /> : null}
      {error ? <ErrorState title="Unable to load reference data" description="Check the administrator permission and try again." onRetry={() => void load()} /> : null}
      {!loading && !error ? <div className="overflow-x-auto rounded-xl border border-divider"><table className="w-full text-left text-sm"><thead className="bg-surface-muted text-heading"><tr><th className="px-4 py-3">Code</th><th className="px-4 py-3">Name</th><th className="px-4 py-3">Status</th></tr></thead><tbody>{items.map((item) => <tr key={item.id} className="border-t border-divider"><td className="px-4 py-3">{item.code ?? "-"}</td><td className="px-4 py-3 font-medium text-heading">{label(item)}</td><td className="px-4 py-3">{item.isActive === false ? "Inactive" : "Active"}</td></tr>)}</tbody></table>{items.length === 0 ? <p className="p-5 text-sm text-text-muted">No configured records.</p> : null}</div> : null}
    </section>
  );
}
