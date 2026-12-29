import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type AriaAttributes } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { TextInput, inputClasses } from "@/components/ui/TextInput";
import type { ActivityFormValues } from "@/features/manager-activities/mappers/activity-form";
import type { ActivitySession } from "@/features/manager-activities/types/manager-activities";
import type { LookupCampus } from "@/features/reference-data/types/reference-data";
import { cn } from "@/libs/cn";

type Props = {
  form: UseFormReturn<ActivityFormValues>;
  index: number;
  campuses: LookupCampus[];
  savedRoom?: ActivitySession["room"];
  roomError?: string;
  locationError?: string;
  linkError?: string;
};

export function SessionLocationFields({ form, index, campuses, savedRoom, roomError, locationError, linkError }: Props) {
  const t = useTranslations("managerActivities.form");
  const path = `sessions.${index}` as const;
  const session = useWatch({ control: form.control, name: path });
  if (!session) return null;

  const { campusId, roomId, locationMode, location, accessMode } = session;
  const selectedCampusId = campusId || (roomId && campuses.find((c) => c.buildings.some((b) => b.rooms.some((r) => r.roomId === roomId)))?.campusId) || "";
  const campus = campuses.find((c) => c.campusId === selectedCampusId);
  const campusOptions = campuses.map((c) => ({ value: c.campusId, label: c.name }));
  if (selectedCampusId && !campus && savedRoom && savedRoom.campusId === selectedCampusId && savedRoom.roomId === roomId) {
    campusOptions.unshift({ value: selectedCampusId, label: savedRoom.campusName });
  }

  function chooseRoom(id: string) {
    if (id !== roomId) form.setValue(`${path}.location`, "", { shouldDirty: true });
    form.setValue(`${path}.roomId`, id, { shouldDirty: true });
    form.setValue(`${path}.locationMode`, id ? "room" : "other", { shouldDirty: true });
    form.clearErrors([`${path}.roomId`, `${path}.location`]);
  }

  return (
    <>
      {accessMode !== "online" ? (
        <>
          <FormField label={t("campus")} size="comfortable" hideRequirementBadge>
            <Select value={selectedCampusId} options={campusOptions} placeholder={t("chooseCampus")} onChange={(event) => {
              form.setValue(`${path}.campusId`, event.target.value, { shouldDirty: true });
              if (locationMode === "room") {
                form.setValue(`${path}.roomId`, "", { shouldDirty: true });
                form.setValue(`${path}.location`, "", { shouldDirty: true });
              }
              form.clearErrors([`${path}.roomId`, `${path}.location`]);
            }} />
          </FormField>
          <FormField label={t("room")} size="comfortable" hint={t("roomHint")} hideRequirementBadge error={roomError ?? (locationMode === "room" ? locationError : undefined)}>
            <RoomPicker key={selectedCampusId} buildings={campus?.buildings ?? []} roomId={roomId} other={locationMode === "other"} onChoose={chooseRoom}
              savedLabel={savedRoom?.roomId === roomId ? savedRoom.name : location} />
          </FormField>
          {locationMode === "other" ? (
            <FormField label={t("location")} size="comfortable" required error={locationError}>
              <TextInput {...form.register(`${path}.location`)} />
            </FormField>
          ) : null}
        </>
      ) : null}
      {accessMode !== "offline" ? (
        <FormField label={t("link")} size="comfortable" hint={t("linkHint")} required error={linkError}>
          <TextInput {...form.register(`${path}.accessLink`)} type="url" />
        </FormField>
      ) : null}
    </>
  );
}

const fold = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\u0111/g, "d");

function RoomPicker({ buildings, roomId, other, savedLabel, onChoose, "aria-describedby": describedBy, ...labelProps }: {
  buildings: LookupCampus["buildings"];
  roomId: string;
  other: boolean;
  savedLabel?: string;
  onChoose: (roomId: string) => void;
  id?: string;
} & Pick<AriaAttributes, "aria-describedby" | "aria-invalid" | "aria-required">) {
  const t = useTranslations("managerActivities.form");
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const panelId = useId();
  const picker = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    searchBox.current?.focus();
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !picker.current?.contains(event.target)) {
        setOpen(false);
        setSearch("");
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  const query = fold(search.trim());
  const selected = buildings.flatMap((b) => b.rooms).find((r) => r.roomId === roomId);
  const groups = buildings.map((b) => ({ ...b, rooms: b.rooms.filter((r) => fold(`${r.code} ${r.name} ${b.code} ${b.name}`).includes(query)) })).filter((b) => b.rooms.length > 0);
  const label = selected ? roomLabel(selected) : roomId ? t("savedRoomUnavailable", { room: savedLabel || roomId }) : other ? t("otherLocation") : t("chooseRoom");

  function close(restoreFocus = false) {
    setOpen(false);
    setSearch("");
    if (restoreFocus) trigger.current?.focus();
  }

  function choose(id: string) {
    onChoose(id);
    close(true);
  }

  return (
    <div ref={picker} onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close(); }} onKeyDown={(event) => {
      if (open && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }
    }}>
      <button {...labelProps} ref={trigger} type="button" aria-expanded={open} aria-controls={panelId}
        aria-describedby={[`${panelId}-selection`, describedBy].filter(Boolean).join(" ")}
        className={cn(inputClasses, "h-auto min-h-12 text-left py-2")} onClick={() => open ? close() : setOpen(true)}>
        <span id={`${panelId}-selection`}>{label}</span> <span aria-hidden="true">▾</span>
      </button>
      <div id={panelId} hidden={!open}>
        {open ? (
          <div className="mt-2 flex flex-col gap-2 rounded-xl border border-divider bg-surface p-2">
            <TextInput ref={searchBox} type="search" value={search} aria-label={t("searchRooms")} placeholder={t("searchRooms")}
              onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
            <div className="max-h-64 overflow-y-auto">
              {groups.map((b) => (
                <details key={`${b.buildingId}:${Boolean(query)}`} open={Boolean(query) || b.rooms.some((r) => r.roomId === roomId)}>
                  <summary className="cursor-pointer rounded-lg px-3 py-2 font-medium text-heading">{b.name}</summary>
                  {/* UI-019: Building → Floor → Room. A room without a floor stays directly under its building; no floor is guessed. */}
                  {byFloor(b.rooms).floors.map(({ floor, rooms }) => (
                    <details key={`${b.buildingId}:${floor}:${Boolean(query)}`} className="ml-3" open={Boolean(query) || rooms.some((r) => r.roomId === roomId)}>
                      <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm font-medium text-heading">{t("floorLabel", { floor })}</summary>
                      <ul className="ml-3">
                        {rooms.map((r) => (
                          <li key={r.roomId}>
                            <button type="button" aria-pressed={r.roomId === roomId} className={choiceClass} onClick={() => choose(r.roomId)}>{roomLabel(r)}</button>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ))}
                  <ul className="ml-3">
                    {byFloor(b.rooms).unplaced.map((r) => (
                      <li key={r.roomId}>
                        <button type="button" aria-pressed={r.roomId === roomId} className={choiceClass} onClick={() => choose(r.roomId)}>{roomLabel(r)}</button>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
              {groups.length === 0 ? <p role="status" className="px-3 py-2 text-sm text-text-muted">{t("noMatchingRooms")}</p> : null}
            </div>
            <button type="button" aria-pressed={other} className={choiceClass} onClick={() => choose("")}>{t("otherLocation")}</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

const choiceClass = "w-full rounded-lg px-3 py-2 text-left text-sm text-heading hover:bg-surface-muted aria-pressed:bg-surface-muted aria-pressed:font-semibold";
const roomLabel = ({ code, name }: { code: string; name: string }) => name === code ? code : `${code} · ${name}`;

type Room = LookupCampus["buildings"][number]["rooms"][number];
const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/** The rooms of a building by floor (in natural order: 2 before 10), and the rooms that have no floor. */
export function byFloor(rooms: Room[]): { floors: { floor: string; rooms: Room[] }[]; unplaced: Room[] } {
  const floors = new Map<string, Room[]>();
  const unplaced: Room[] = [];
  for (const room of rooms) {
    const floor = room.floor?.trim();
    if (floor) floors.set(floor, [...(floors.get(floor) ?? []), room]);
    else unplaced.push(room);
  }
  return { floors: [...floors.entries()].sort(([a], [b]) => natural(a, b)).map(([floor, list]) => ({ floor, rooms: list })), unplaced };
}
