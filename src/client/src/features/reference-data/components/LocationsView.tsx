"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { TextInput } from "@/components/ui/TextInput";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { useMessage } from "@/i18n/useMessage";
import { msg } from "@/i18n/message";
import { toUserMessage } from "@/libs/error-messages";
import { ChangeErrors, useChange } from "@/features/admin-users/components/ChangeFeedback";
import { CheckboxField, NameFields, fieldMessage, removeNotice } from "@/features/reference-data/components/shared";
import { useLocalName } from "@/features/reference-data/hooks/useLocalName";
import { referenceDataService } from "@/features/reference-data/services/reference-data.service";
import {
  ROOM_TYPES,
  type Building, type BuildingForm, type Campus, type CampusForm, type Removal, type Room, type RoomForm,
} from "@/features/reference-data/types/reference-data";

const blankCampus = (): CampusForm => ({ code: "", nameVi: "", nameEn: "", address: "", mapUrl: "", latitude: "", longitude: "", aliases: "", isActive: true });
const campusFormOf = (c: Campus): CampusForm => ({
  code: c.code, nameVi: c.nameVi, nameEn: c.nameEn, address: c.address ?? "", mapUrl: c.mapUrl ?? "",
  latitude: c.latitude === null ? "" : String(c.latitude), longitude: c.longitude === null ? "" : String(c.longitude),
  aliases: c.aliases.join("; "), isActive: c.isActive,
});
const blankBuilding = (campusId: string): BuildingForm => ({ campusId, code: "", nameVi: "", nameEn: "", isActive: true });
const buildingFormOf = (b: Building): BuildingForm => ({ campusId: b.campusId, code: b.code, nameVi: b.nameVi, nameEn: b.nameEn, isActive: b.isActive });
const blankRoom = (buildingId: string): RoomForm => ({ buildingId, code: "", nameVi: "", nameEn: "", floor: "", type: "classroom", capacity: "", accessible: false, isActive: true });
const roomFormOf = (r: Room): RoomForm => ({
  buildingId: r.buildingId, code: r.code, nameVi: r.nameVi, nameEn: r.nameEn, floor: r.floor ?? "", type: r.type,
  capacity: r.capacity === null ? "" : String(r.capacity), accessible: r.accessible, isActive: r.isActive,
});

/** Which dialog is open; the campus, building or room it edits (null = add). */
type Editing =
  | { kind: "campus"; campus: Campus | null }
  | { kind: "building"; campus: Campus; building: Building | null }
  | { kind: "room"; building: Building; room: Room | null };
/** What the confirm dialog is about to remove, with the call that removes it. */
type Removing = { name: string; call: () => Promise<Removal> };

/** The locations admin screen (specs/011): campuses → buildings → rooms, with a room search. */
export function LocationsView() {
  const t = useTranslations("referenceData.locations");
  const tc = useTranslations("referenceData.common");
  const tm = useMessage();
  const localName = useLocalName();
  const [search, setSearch] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const campuses = useAsyncResource(() => referenceDataService.listCampuses(includeInactive), ["campuses", includeInactive]);
  const buildings = useAsyncResource(() => referenceDataService.listBuildings(includeInactive), ["buildings", includeInactive]);
  const rooms = useAsyncResource(() => referenceDataService.listRooms(search, includeInactive), ["rooms", search, includeInactive]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [campusDraft, setCampusDraft] = useState<CampusForm>(blankCampus);
  const [buildingDraft, setBuildingDraft] = useState<BuildingForm>(() => blankBuilding(""));
  const [roomDraft, setRoomDraft] = useState<RoomForm>(() => blankRoom(""));
  const [removing, setRemoving] = useState<Removing | null>(null);
  const reload = () => { campuses.retry(); buildings.retry(); rooms.retry(); };
  const change = useChange(reload);
  const error = (field: string) => fieldMessage(change.error, field);

  // A search hides buildings and campuses without a matching room.
  const searching = search.trim() !== "";
  const roomsOf = (b: Building) => (rooms.data ?? []).filter((r) => r.buildingId === b.buildingId);
  const buildingsOf = (c: Campus) => (buildings.data ?? []).filter((b) => b.campusId === c.campusId && (!searching || roomsOf(b).length > 0));
  const campusList = (campuses.data ?? []).filter((c) => !searching || buildingsOf(c).length > 0);
  const failed = [campuses, buildings, rooms].find((r) => r.status === "error");

  function openCampus(campus: Campus | null) {
    setCampusDraft(campus ? campusFormOf(campus) : blankCampus());
    change.clearError();
    setEditing({ kind: "campus", campus });
  }
  function openBuilding(campus: Campus, building: Building | null) {
    setBuildingDraft(building ? buildingFormOf(building) : blankBuilding(campus.campusId));
    change.clearError();
    setEditing({ kind: "building", campus, building });
  }
  function openRoom(building: Building, room: Room | null) {
    setRoomDraft(room ? roomFormOf(room) : blankRoom(building.buildingId));
    change.clearError();
    setEditing({ kind: "room", building, room });
  }
  function close() { setEditing(null); reload(); }
  function saved(name: string, created: boolean) {
    setNotice(msg(created ? "referenceData.common.created" : "referenceData.common.saved", { name }));
    setEditing(null);
    reload();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    if (editing.kind === "campus") {
      const target = editing.campus;
      const done = await change.run(() => (target ? referenceDataService.updateCampus(target, campusDraft) : referenceDataService.createCampus(campusDraft)));
      if (done) saved(localName(done), target === null);
    } else if (editing.kind === "building") {
      const target = editing.building;
      const done = await change.run(() => (target ? referenceDataService.updateBuilding(target, buildingDraft) : referenceDataService.createBuilding(buildingDraft)));
      if (done) saved(localName(done), target === null);
    } else {
      const target = editing.room;
      const done = await change.run(() => (target ? referenceDataService.updateRoom(target, roomDraft) : referenceDataService.createRoom(roomDraft)));
      if (done) saved(localName(done), target === null);
    }
  }

  async function confirmRemove() {
    const target = removing;
    setRemoving(null);
    if (!target) return;
    const result = await removeNotice(change, target.name, target.call);
    if (result) setNotice(result);
    reload();
  }

  const roomColumns = (building: Building): Column<Room>[] => [
    { key: "code", header: tc("code"), className: "whitespace-nowrap font-semibold text-heading", cell: (r) => r.code },
    { key: "name", header: tc("nameVi"), cell: (r) => localName(r) },
    { key: "floor", header: t("floor"), className: "whitespace-nowrap", cell: (r) => r.floor ?? "—" },
    { key: "type", header: t("type"), className: "whitespace-nowrap", cell: (r) => t(`roomTypes.${r.type}`) },
    { key: "capacity", header: t("capacity"), className: "whitespace-nowrap", cell: (r) => r.capacity ?? "—" },
    { key: "accessible", header: t("accessible"), cell: (r) => (r.accessible ? tc("yes") : tc("no")) },
    { key: "status", header: tc("status"), cell: (r) => <StatusBadge status={r.isActive ? "active" : "inactive"} /> },
    {
      key: "actions", header: tc("actions"), className: "text-right whitespace-nowrap",
      cell: (r) => (
        <div className="flex flex-nowrap justify-end gap-2">
          <IconButton size="sm" variant="outline" icon={PencilSimpleIcon} label={`${tc("edit")}: ${r.code}`} onClick={() => openRoom(building, r)} />
          <IconButton size="sm" variant="dangerOutline" icon={TrashIcon} label={`${tc("remove")}: ${r.code}`} onClick={() => setRemoving({ name: localName(r), call: () => referenceDataService.removeRoom(r) })} />
        </div>
      ),
    },
  ];

  return (
    <section aria-label={t("treeLabel")} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-[14rem] flex-1">
          <FormField label={t("search")} size="comfortable">
            <TextInput type="search" value={search} placeholder={t("searchPlaceholder")} onChange={(e) => setSearch(e.target.value)} />
          </FormField>
        </div>
        <CheckboxField label={tc("showInactive")} checked={includeInactive} onChange={setIncludeInactive} />
        <Button size="sm" onClick={() => openCampus(null)}>{t("addCampus")}</Button>
      </div>
      {notice ? <p role="status" className="text-sm font-medium text-success">{tm(notice)}</p> : null}
      <ChangeErrors change={change} />
      {failed ? <ErrorState className="min-h-0" title={tc("loadFailed")} description={tm(toUserMessage(failed.error, "load"))} onRetry={reload} /> : null}
      {campuses.status === "loading" && campuses.data === null ? <p role="status" className="text-sm text-text-muted">…</p> : null}
      {campuses.status === "success" && campusList.length === 0 && !searching ? <EmptyState className="min-h-0" title={t("noCampuses")} /> : null}
      {searching && rooms.status === "success" && campusList.length === 0 ? <p className="text-sm text-text-muted">{t("noMatch")}</p> : null}

      {campusList.map((campus) => (
        <SurfaceCard key={campus.campusId} className="flex flex-col gap-4 p-5" aria-label={localName(campus)}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="flex flex-wrap items-center gap-2 text-lg font-semibold text-heading">
                {localName(campus)}
                <span className="text-sm font-normal text-text-muted">{campus.code}</span>
                {campus.isActive ? null : <StatusBadge status="inactive" />}
              </h3>
              {campus.address ? <p className="mt-1 text-sm text-text-muted">{campus.address}</p> : null}
              {campus.mapUrl ? (
                <a href={campus.mapUrl} target="_blank" rel="noopener noreferrer" aria-label={t("openInMapsFor", { name: localName(campus) })} className="text-sm font-medium text-primary underline-offset-2 hover:underline">
                  {t("openInMaps")}
                </a>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <IconButton size="sm" variant="outline" icon={PencilSimpleIcon} label={`${tc("edit")}: ${campus.code}`} onClick={() => openCampus(campus)} />
              <Button size="sm" variant="outline" onClick={() => openBuilding(campus, null)}>{t("addBuilding")}</Button>
              <IconButton size="sm" variant="dangerOutline" icon={TrashIcon} label={`${tc("remove")}: ${campus.code}`} onClick={() => setRemoving({ name: localName(campus), call: () => referenceDataService.removeCampus(campus) })} />
            </div>
          </div>
          {buildingsOf(campus).length === 0 ? <p className="text-sm text-text-muted">{t("noBuildings")}</p> : null}
          {buildingsOf(campus).map((building) => (
            <div key={building.buildingId} className="flex flex-col gap-3 border-t border-divider pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex flex-wrap items-center gap-2 text-base font-semibold text-heading">
                  {localName(building)}
                  <span className="text-sm font-normal text-text-muted">{building.code}</span>
                  {building.isActive ? null : <StatusBadge status="inactive" />}
                  <span className="text-sm font-normal text-text-muted">{t("rooms", { count: roomsOf(building).length })}</span>
                </h4>
                <div className="flex flex-wrap gap-2">
                  <IconButton size="sm" variant="outline" icon={PencilSimpleIcon} label={`${tc("edit")}: ${building.code}`} onClick={() => openBuilding(campus, building)} />
                  <Button size="sm" variant="outline" onClick={() => openRoom(building, null)}>{t("addRoom")}</Button>
                  <IconButton size="sm" variant="dangerOutline" icon={TrashIcon} label={`${tc("remove")}: ${building.code}`} onClick={() => setRemoving({ name: localName(building), call: () => referenceDataService.removeBuilding(building) })} />
                </div>
              </div>
              <DataTable
                caption={`${t("room")} · ${building.code}`}
                columns={roomColumns(building)}
                rows={roomsOf(building)}
                rowKey={(r) => r.roomId}
                empty={<EmptyState className="min-h-0 border-0" title={t("noRooms")} />}
              />
            </div>
          ))}
        </SurfaceCard>
      ))}

      {editing?.kind === "campus" ? (
        <Dialog open title={editing.campus ? t("editCampus") : t("addCampus")} onClose={close}>
          <form onSubmit={submit} noValidate aria-label={editing.campus ? t("editCampus") : t("addCampus")} className="flex flex-col gap-4">
            <ChangeErrors change={change} />
            <FormField label={tc("code")} size="comfortable" required error={error("code")}>
              <TextInput value={campusDraft.code} onChange={(e) => setCampusDraft({ ...campusDraft, code: e.target.value })} />
            </FormField>
            <NameFields vi={campusDraft.nameVi} en={campusDraft.nameEn} onVi={(nameVi) => setCampusDraft({ ...campusDraft, nameVi })} onEn={(nameEn) => setCampusDraft({ ...campusDraft, nameEn })} error={error} />
            <FormField label={t("address")} size="comfortable" error={error("address")}>
              <TextInput value={campusDraft.address} onChange={(e) => setCampusDraft({ ...campusDraft, address: e.target.value })} />
            </FormField>
            <FormField label={t("mapUrl")} size="comfortable" error={error("mapUrl")}>
              <TextInput type="url" value={campusDraft.mapUrl} onChange={(e) => setCampusDraft({ ...campusDraft, mapUrl: e.target.value })} />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label={t("latitude")} size="comfortable" hint={t("coordinatesHint")} error={error("latitude")}>
                <TextInput type="number" step="any" value={campusDraft.latitude} onChange={(e) => setCampusDraft({ ...campusDraft, latitude: e.target.value })} />
              </FormField>
              <FormField label={t("longitude")} size="comfortable" error={error("longitude")}>
                <TextInput type="number" step="any" value={campusDraft.longitude} onChange={(e) => setCampusDraft({ ...campusDraft, longitude: e.target.value })} />
              </FormField>
            </div>
            <FormField label={t("aliases")} size="comfortable" error={error("aliases")}>
              <TextInput value={campusDraft.aliases} onChange={(e) => setCampusDraft({ ...campusDraft, aliases: e.target.value })} />
            </FormField>
            <CheckboxField label={tc("active")} checked={campusDraft.isActive} onChange={(isActive) => setCampusDraft({ ...campusDraft, isActive })} />
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="ghost" onClick={close}>{tc("cancel")}</Button>
              <Button type="submit" isLoading={change.pending} disabled={!campusDraft.code.trim()}>{tc("save")}</Button>
            </div>
          </form>
        </Dialog>
      ) : null}

      {editing?.kind === "building" ? (
        <Dialog open title={editing.building ? t("editBuilding") : t("addBuilding")} onClose={close}>
          <form onSubmit={submit} noValidate aria-label={editing.building ? t("editBuilding") : t("addBuilding")} className="flex flex-col gap-4">
            <ChangeErrors change={change} />
            <FormField label={tc("code")} size="comfortable" required error={error("code")}>
              <TextInput value={buildingDraft.code} onChange={(e) => setBuildingDraft({ ...buildingDraft, code: e.target.value })} />
            </FormField>
            <NameFields vi={buildingDraft.nameVi} en={buildingDraft.nameEn} onVi={(nameVi) => setBuildingDraft({ ...buildingDraft, nameVi })} onEn={(nameEn) => setBuildingDraft({ ...buildingDraft, nameEn })} error={error} />
            <CheckboxField label={tc("active")} checked={buildingDraft.isActive} onChange={(isActive) => setBuildingDraft({ ...buildingDraft, isActive })} />
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="ghost" onClick={close}>{tc("cancel")}</Button>
              <Button type="submit" isLoading={change.pending} disabled={!buildingDraft.code.trim()}>{tc("save")}</Button>
            </div>
          </form>
        </Dialog>
      ) : null}

      {editing?.kind === "room" ? (
        <Dialog open title={editing.room ? t("editRoom") : t("addRoom")} onClose={close}>
          <form onSubmit={submit} noValidate aria-label={editing.room ? t("editRoom") : t("addRoom")} className="flex flex-col gap-4">
            <ChangeErrors change={change} />
            <FormField label={tc("code")} size="comfortable" required error={error("code")}>
              <TextInput value={roomDraft.code} onChange={(e) => setRoomDraft({ ...roomDraft, code: e.target.value })} />
            </FormField>
            <NameFields vi={roomDraft.nameVi} en={roomDraft.nameEn} onVi={(nameVi) => setRoomDraft({ ...roomDraft, nameVi })} onEn={(nameEn) => setRoomDraft({ ...roomDraft, nameEn })} error={error} />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label={t("type")} size="comfortable" required error={error("type")}>
                <Select
                  value={roomDraft.type}
                  onChange={(e) => setRoomDraft({ ...roomDraft, type: e.target.value as RoomForm["type"] })}
                  options={ROOM_TYPES.map((type) => ({ value: type, label: t(`roomTypes.${type}`) }))}
                />
              </FormField>
              <FormField label={t("capacity")} size="comfortable" error={error("capacity")}>
                <TextInput type="number" min={0} value={roomDraft.capacity} onChange={(e) => setRoomDraft({ ...roomDraft, capacity: e.target.value })} />
              </FormField>
              <FormField label={t("floor")} size="comfortable" hint={t("floorHint")} error={error("floor")}>
                <TextInput value={roomDraft.floor} maxLength={20} onChange={(e) => setRoomDraft({ ...roomDraft, floor: e.target.value })} />
              </FormField>
            </div>
            <CheckboxField label={t("accessible")} checked={roomDraft.accessible} onChange={(accessible) => setRoomDraft({ ...roomDraft, accessible })} />
            <CheckboxField label={tc("active")} checked={roomDraft.isActive} onChange={(isActive) => setRoomDraft({ ...roomDraft, isActive })} />
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="ghost" onClick={close}>{tc("cancel")}</Button>
              <Button type="submit" isLoading={change.pending} disabled={!roomDraft.code.trim()}>{tc("save")}</Button>
            </div>
          </form>
        </Dialog>
      ) : null}

      <ConfirmDialog
        open={removing !== null}
        title={removing ? tc("removeQuestion", { name: removing.name }) : ""}
        confirmLabel={tc("removeAction")}
        confirmVariant="danger"
        onConfirm={confirmRemove}
        onCancel={() => setRemoving(null)}
      >
        {tc("removeBody")}
      </ConfirmDialog>
    </section>
  );
}
