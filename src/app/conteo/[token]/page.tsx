"use client";

// Public: whoever has the link fills how much to order. No session; the token is the key.

import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES } from "@/types/businessBranch.types";
import { CountItem, CountQty, CountUnits, FIXED_PIECES, shortNames } from "@/utils/count-list";
import { cleanName, UNIT_SUGGESTIONS } from "@/utils/orders.utils";
import { Button, Select, SelectItem, Spinner } from "@heroui/react";
import clsx from "clsx";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type List = { title: string; unit: string; items: CountItem[] };
type Draft = { text: Record<string, string>; unit: string; units: CountUnits; pieces?: Record<string, number> };
const num = (n: number) => String(n).replace(".", ",");
/** What she needs to decide, in words: how much is left and how fast it goes. */
function Status({ stock, pace }: { stock: number; pace: number }) {
  const month = Math.round(pace * 4.3);
  return (
    <span className="block text-sm leading-tight text-soft-light">
      <span className={clsx("block", stock <= 0 ? "font-semibold text-danger" : stock < month && "font-semibold text-warning")}>
        {stock <= 0 ? "Agotado" : `Quedan ${num(stock)}`}
      </span>
      {month ? `vende ${month} al mes` : "casi no se vende"}
    </span>
  );
}

function UnitSelect({ value, onChange, label }: { value: string; onChange: (unit: string) => void; label: string }) {
  // The list may have been created with a unit typed by hand.
  const options = UNIT_SUGGESTIONS.includes(value) ? UNIT_SUGGESTIONS : [value, ...UNIT_SUGGESTIONS];
  return (
    <Select
      aria-label={label}
      className="w-32 shrink-0"
      classNames={{ value: "text-base" }}
      selectedKeys={[value]}
      disallowEmptySelection
      onSelectionChange={(keys) => onChange(String(Array.from(keys)[0]))}
      items={options.map((key) => ({ key }))}
    >
      {(o) => <SelectItem key={o.key}>{o.key}</SelectItem>}
    </Select>
  );
}

const parse = (text: Record<string, string>): CountQty => {
  const qty: CountQty = {};
  for (const [key, value] of Object.entries(text)) {
    const [id, branch] = key.split(":");
    const n = Number(value.replace(",", "."));
    if (n > 0) (qty[id] ??= {})[branch as (typeof BUSINESS_BRANCHES)[number]] = n;
  }
  return qty;
};

export default function CountPage() {
  const { token } = useParams<{ token: string }>();
  const url = `/api/count-lists/${token}`;
  // What the server has not confirmed yet also lives on the phone, so closing or losing signal loses nothing.
  const local = `count-list:${token}`;
  const [list, setList] = useState<List | null>(null);
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<Draft>({ text: {}, unit: "und", units: {} });
  const { text, unit, units, pieces = {} } = draft;
  const [save, setSave] = useState<"" | "saving" | "saved" | "error">("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    fetch(url)
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) {
          localStorage.removeItem(local);
          return setMessage(d.message);
        }
        const qty = d.list.qty as CountQty;
        const text = Object.fromEntries(Object.entries(qty).flatMap(([id, per]) => Object.entries(per).map(([b, n]) => [`${id}:${b}`, num(n!)])));
        const pending = localStorage.getItem(local);
        if (pending) change(JSON.parse(pending));
        else setDraft({ text, unit: d.list.unit, units: d.list.units, pieces: d.list.pieces });
        setList(d.list);
      })
      .catch(() => setMessage("Sin conexión. Vuelve a abrir el enlace."));
  }, [url]);

  useEffect(() => {
    window.addEventListener("pagehide", flush);
    window.addEventListener("online", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("online", flush);
    };
  }, [url]);

  const put = ({ text, unit, units, pieces }: Draft, submit = false) =>
    fetch(url, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ qty: parse(text), unit: UNIT_SUGGESTIONS.includes(unit) ? unit : undefined, units, pieces, submit }),
      keepalive: true,
    })
      .then((r) => r.ok)
      .catch(() => false);

  const sync = async (next: Draft) => {
    const sent = JSON.stringify(next);
    const ok = await put(next);
    // Only forget the phone's copy if she hasn't typed since.
    if (ok && localStorage.getItem(local) === sent) localStorage.removeItem(local);
    setSave(ok ? "saved" : "error");
  };
  const flush = () => {
    const pending = localStorage.getItem(local);
    if (!pending) return;
    clearTimeout(timer.current);
    sync(JSON.parse(pending));
  };
  function change(next: Draft) {
    setDraft(next);
    setSave("saving");
    localStorage.setItem(local, JSON.stringify(next));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => sync(next), 800);
  }

  const setPieces = (id: string, value: string) =>
    /^\d{0,6}$/.test(value) && change({ ...draft, pieces: { ...pieces, [id]: Number(value) } });
  const type = (key: string, value: string) => /^\d*([.,]\d*)?$/.test(value) && change({ ...draft, text: { ...text, [key]: value } });

  const send = async () => {
    clearTimeout(timer.current);
    setSending(true);
    if (await put(draft, true)) {
      localStorage.removeItem(local);
      setSent(true);
    } else setSave("error");
    setSending(false);
  };

  if (message) return <main className="flex h-dvh items-center justify-center p-6 text-center">{message}</main>;
  if (!list) return <main className="flex h-dvh items-center justify-center"><Spinner label="Cargando…" /></main>;
  if (sent) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg">✓ Lista enviada. ¡Gracias!</p>
        <Button variant="flat" size="lg" onPress={() => setSent(false)}>Cambiar algo</Button>
      </main>
    );
  }

  const qty = parse(text);
  // Shortened within its own block: "TINTE LISSIA" is only repeated among the dyes.
  const blocks = new Map<string, CountItem[]>();
  for (const i of list.items) blocks.set(i.section ?? "", [...(blocks.get(i.section ?? "") ?? []), i]);
  const short = new Map([...blocks.values()].flatMap((items) => shortNames(items.map((i) => cleanName(i.name))).map((n, k) => [items[k].id, n] as const)));
  const names = list.items.map((i) => short.get(i.id)!);
  const unitOf = (id: string) => units[id] ?? unit;
  const any = list.items.some((i) => BUSINESS_BRANCHES.some((b) => qty[i.id]?.[b]));

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-3 px-3">
      <h1 className="sticky top-0 z-20 -mx-3 bg-background px-3 py-3 text-xl font-semibold capitalize shadow-md shadow-black/30">
        {list.title}
      </h1>
          <header className="flex flex-col gap-2">
            <p className="text-sm text-soft-light">Escribe cuánto pedir para cada tienda. Si no quieres uno, déjalo vacío.</p>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span>Pedir todo en</span>
              {/* Choosing here clears the ones picked row by row: "everything" means everything. */}
              <UnitSelect label="Unidad para todos" value={unit} onChange={(u) => change({ ...draft, unit: u, units: {}, pieces: {} })} />
            </div>
          </header>

        <ul className="flex-1">
          {list.items.map((item, i) => (
            <li key={item.id} className="mb-3 flex flex-col gap-2 rounded-2xl bg-light/5 p-3">
              {blocks.size > 1 && item.section !== list.items[i - 1]?.section && (
                <p className="-mx-3 -mt-3 rounded-t-2xl bg-primary/20 px-3 py-2 text-base font-semibold uppercase">{item.section}</p>
              )}
              <div className="flex items-center justify-between gap-3">
                <h2 className="min-w-0 text-lg leading-snug font-semibold break-words">{names[i]}</h2>
                <UnitSelect label={`Unidad de ${names[i]}`} value={unitOf(item.id)} onChange={(u) => change({ ...draft, units: { ...units, [item.id]: u }, pieces: { ...pieces, [item.id]: 0 } })} />
              </div>
              {!FIXED_PIECES[unitOf(item.id)] && (
                <label className="flex items-center justify-between gap-3 text-sm text-soft-light">
                  <span>¿Cuántas unidades trae cada {unitOf(item.id)}? (si lo sabes)</span>
                  <input
                    className="h-10 w-20 shrink-0 rounded-xl border border-light/20 bg-light/5 text-center text-base text-light outline-none focus:border-primary"
                    inputMode="numeric"
                    placeholder={String(item.packs?.[unitOf(item.id)] ?? "—")}
                    value={pieces[item.id] || ""}
                    onChange={(e) => setPieces(item.id, e.target.value)}
                  />
                </label>
              )}
              <div className="grid grid-cols-2 gap-3">
                {BUSINESS_BRANCHES.map((b) => {
                  const key = `${item.id}:${b}`;
                  return (
                    <label key={b} className="flex cursor-pointer flex-col gap-1">
                      <span className="text-sm font-semibold text-primary">{BUSINESS_BRANCH_MAP[b].title}</span>
                      {item.links[b] ? (
                        <Status stock={item.stock[b] ?? 0} pace={item.pace[b] ?? 0} />
                      ) : (
                        <span className="block text-sm leading-tight text-soft-light">Aquí todavía no se vende</span>
                      )}
                      <input
                        aria-label={`${names[i]}: cuánto pedir para ${BUSINESS_BRANCH_MAP[b].title}`}
                        className={clsx(
                          "mt-auto h-14 w-full rounded-xl border-2 text-center text-2xl font-semibold text-light outline-none focus:border-primary",
                          text[key] ? "border-primary bg-primary/10" : "border-light/20 bg-light/5",
                        )}
                        inputMode="decimal"
                        enterKeyHint="done"
                        placeholder="—"
                        value={text[key] ?? ""}
                        onChange={(e) => type(key, e.target.value)}
                      />
                    </label>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>

      <footer className="sticky bottom-0 z-20 -mx-3 flex flex-col gap-2 bg-background p-3">
        <p className={clsx("text-center text-sm", save === "error" ? "text-danger" : "text-soft-light")} role="status">
          {save === "saving" && "Guardando…"}
          {save === "saved" && "✓ Guardado"}
          {save === "error" && "Sin conexión: quedó guardado en este teléfono."}
        </p>
        <Button color="primary" size="lg" isDisabled={!any} isLoading={sending} onPress={send}>Confirmar pedido</Button>
      </footer>
    </main>
  );
}
