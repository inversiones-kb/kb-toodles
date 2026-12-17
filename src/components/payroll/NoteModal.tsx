"use client";

import { FIELD } from "@/components/forms/field-style";
import { authFetch } from "@/lib/auth-fetch";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { caracasTime, dayLabel } from "@/utils/payroll";
import { NOTE_KINDS, type NoteKind } from "@/utils/payroll-notes";
import { parseDate } from "@internationalized/date";
import { Button, Chip, DatePicker, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from "@heroui/react";
import { IconFileCheck, IconGift, IconThumbDown, IconThumbUp, IconUserPlus, IconX } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

// What the store administrator notes about someone: did something wrong or very well, deserves a bonus, seems to have a justified absence.
// None of it moves money: the app admin reads it, sorted by importance, when she decides the quincena.
const ORDER: NoteKind[] = ["INCIDENT", "PRAISE", "BONUS_SUGGESTION", "JUSTIFICATION_SUGGESTION"];
const LOOK: Record<NoteKind, { Icon: typeof IconGift; ring: string; tint: string }> = {
  INCIDENT: { Icon: IconThumbDown, ring: "ring-danger", tint: "bg-danger/15 text-danger" },
  PRAISE: { Icon: IconThumbUp, ring: "ring-primary", tint: "bg-primary/15 text-primary" },
  BONUS_SUGGESTION: { Icon: IconGift, ring: "ring-success", tint: "bg-success/15 text-success" },
  JUSTIFICATION_SUGGESTION: { Icon: IconFileCheck, ring: "ring-warning", tint: "bg-warning/15 text-warning" },
};
const plain = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function NoteModal({ branch, date, minDate, people, initialId, onClose, onSaved }: { branch: BusinessBranch; date: string; minDate: string; people: { id: string; name: string }[]; initialId: string; onClose: () => void; onSaved: () => void }) {
  const [type, setType] = useState<NoteKind>("INCIDENT");
  const [ids, setIds] = useState<string[]>([initialId]);
  const [adding, setAdding] = useState("");
  const [day, setDay] = useState(date);
  const [time, setTime] = useState(caracasTime(new Date()));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [reasons, setReasons] = useState<string[]>([]);
  const cfg = NOTE_KINDS[type];
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? "";

  useEffect(() => {
    let alive = true;
    authFetch(`/api/payroll/events?branch=${branch}&type=${type}`)
      .then((r) => r.json())
      .then((d) => alive && setReasons(d?.success ? d.notes : []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [branch, type]);
  const suggested = reasons.filter((r) => !cfg.quick.some((q) => plain(q) === plain(r)) && plain(r) !== plain(note.trim()) && plain(r).includes(plain(note.trim()))).slice(0, 4);
  // Matches for "add someone": only for the kinds that can name several people (a truck unloaded by three).
  const matches = adding.trim() ? people.filter((p) => !ids.includes(p.id) && plain(p.name).includes(plain(adding.trim()))).slice(0, 5) : [];

  const pick = (t: NoteKind) => {
    setType(t);
    if (!NOTE_KINDS[t].many) setIds((x) => x.slice(0, 1));
    setAdding("");
  };
  const save = async () => {
    setSaving(true);
    const results = await Promise.all(ids.map((id) => authFetch("/api/payroll/events", { method: "POST", body: JSON.stringify({ employee_id: id, branch, date: day, type, time, note: note.trim() }) }).then((r) => r.ok)));
    setSaving(false);
    const failed = results.filter((ok) => !ok).length;
    if (failed) return toast.error(failed === ids.length ? "No se pudo anotar" : `Falló para ${failed} persona(s). Revisa e inténtalo otra vez.`);
    toast.success(ids.length > 1 ? `Anotado para ${ids.length} personas` : "Anotado");
    onSaved();
    onClose();
  };

  return (
    <Modal isOpen onClose={onClose} size="md" placement="center" scrollBehavior="inside">
      <ModalContent>
        <ModalHeader className="flex flex-col gap-0.5 pb-2">
          <span className="text-lg capitalize">{name(initialId)}</span>
          <span className="text-sm font-normal text-soft-light">Nueva anotación · ¿qué quieres anotar?</span>
        </ModalHeader>
        <ModalBody className="gap-4 py-2">
          <div className="grid grid-cols-2 gap-2">
            {ORDER.map((t) => {
              const { Icon, ring, tint } = LOOK[t];
              const on = type === t;
              return (
                <button key={t} type="button" onClick={() => pick(t)} className={"flex items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm transition " + (on ? `bg-layer-3 ring-2 ${ring}` : "bg-layer-3/60 hover:bg-layer-3")}>
                  <span className={"flex size-8 shrink-0 items-center justify-center rounded-lg " + tint}>
                    <Icon size={18} />
                  </span>
                  <span className="font-medium leading-tight">{NOTE_KINDS[t].title}</span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-soft-light">{cfg.hint}</p>

          {cfg.quick.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {cfg.quick.map((q) => (
                <Chip key={q} size="sm" variant={plain(note.trim()) === plain(q) ? "solid" : "flat"} color={plain(note.trim()) === plain(q) ? "success" : "default"} className="cursor-pointer" onClick={() => setNote(q)}>
                  {q}
                </Chip>
              ))}
            </div>
          )}
          <Input variant="bordered" classNames={FIELD} autoFocus size="sm" label={ids.length > 1 && cfg.placeholderMany ? cfg.placeholderMany : cfg.placeholder} value={note} onValueChange={setNote} maxLength={300} />
          {suggested.length > 0 && (
            <div className="-mt-2 flex flex-wrap gap-1.5">
              {suggested.map((r) => (
                <Chip key={r} size="sm" variant="flat" className="cursor-pointer" onClick={() => setNote(r)}>
                  {r}
                </Chip>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <DatePicker size="sm" label="Día" value={parseDate(day)} minValue={parseDate(minDate)} maxValue={parseDate(date)} onChange={(v) => v && setDay(v.toString())} />
            <Input variant="bordered" classNames={FIELD} type="time" size="sm" label="Hora" value={time} onValueChange={setTime} />
          </div>

          {cfg.many && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {ids.map((id) => (
                  <Chip key={id} size="sm" color="primary" variant="flat" className="capitalize" onClose={ids.length > 1 ? () => setIds((x) => x.filter((y) => y !== id)) : undefined}>
                    {name(id)}
                  </Chip>
                ))}
              </div>
              <Input variant="bordered" classNames={FIELD} size="sm" placeholder="Agregar a otra persona…" value={adding} onValueChange={setAdding} startContent={<IconUserPlus size={16} className="text-soft-light" />} endContent={adding ? <IconX size={14} className="cursor-pointer text-soft-light" onClick={() => setAdding("")} /> : null} />
              {matches.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {matches.map((p) => (
                    <Chip
                      key={p.id}
                      size="sm"
                      variant="flat"
                      className="cursor-pointer capitalize"
                      onClick={() => {
                        setIds((x) => [...x, p.id]);
                        setAdding("");
                      }}
                    >
                      + {p.name}
                    </Chip>
                  ))}
                </div>
              )}
            </div>
          )}
          <p className="text-xs text-soft-light">{dayLabel(day)} · {time}</p>
        </ModalBody>
        <ModalFooter>
          <Button variant="light" onPress={onClose}>
            Cancelar
          </Button>
          <Button color="primary" isLoading={saving} isDisabled={!note.trim() || !day || !/^\d{2}:\d{2}$/.test(time)} onPress={save}>
            {ids.length > 1 ? `Anotar a ${ids.length} personas` : "Anotar"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
