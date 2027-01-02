"use client";

import Slide from "@/components/assistant/Slide";
import PuntoDayChip from "@/components/registerBalances/PuntoDayChip";
import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import type { Card, ProposalState } from "@/utils/assistant";
import { DebtProposal, DebtsCard } from "@/components/assistant/Debts";
import PriceProposal from "@/components/assistant/PriceProposal";
import PricesProposal from "@/components/assistant/PricesProposal";
import Proposal from "@/components/assistant/Proposal";
import { METHODS_OF } from "@/utils/cash-methods";
import { cleanName } from "@/utils/orders.utils";
import { bankCrosses, crossText, type DayShiftSummary, signedBs, signedCop } from "@/utils/today";
import { ORDER_STATUS_MAP, type OrderStatus } from "@/validations/purchase-order.validations";
import { Chip } from "@heroui/react";
import { IconCheck, IconChevronDown, IconChevronRight } from "@tabler/icons-react";
import clsx from "clsx";
import Link from "next/link";
import { Fragment, useState } from "react";

const num = (n: number) => new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(n);
const cop = (n: number) => `$${num(n)}`;
const decimals = (n: number) => new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(n);
const METHOD_LABELS = [
  ["pesos", "Efectivo en pesos", cop],
  ["punto", "Punto de venta", (n: number) => `Bs ${decimals(n)}`],
  ["pago_movil", "Pago móvil", (n: number) => `Bs ${decimals(n)}`],
  ["efectivo_bs", "Efectivo bolívares", (n: number) => `Bs ${decimals(n)}`],
  ["dolares", "Cuenta dólares", (n: number) => `US$ ${decimals(n)}`],
  ["otros", "Otros", decimals],
] as const;
const MoneyLine = ({ label, value }: { label: string; value: string }) => (
  <p className="flex justify-between gap-3 text-sm">
    <span className="text-soft-light">{label}</span>
    <span className="tabular-nums">{value}</span>
  </p>
);
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("es-VE", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const period = (from: string, to: string) => (from === to ? `el ${shortDay(from)}` : `del ${shortDay(from)} al ${shortDay(to)}`);
const monthName = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString("es-VE", { timeZone: "UTC", month: "short", year: "2-digit" });
const stockTone = (stock: number) => (stock <= 0 ? "text-error" : stock <= 5 ? "text-warning" : "text-light");

/** Long lists show a few rows and open on request. */
function Rows<T>({ items, total, first = 6, render }: { items: T[]; total?: number; first?: number; render: (item: T) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, first);
  return (
    <>
      {shown.map(render)}
      {items.length > first && (
        <button type="button" onClick={() => setAll(!all)} className="cursor-pointer py-1 text-xs text-primary">
          {all ? "Ver menos" : `Ver ${items.length - first} más`}
        </button>
      )}
      {all && total !== undefined && total > items.length && <p className="text-xs text-soft-light">Hay {total - items.length} más: pide algo más específico.</p>}
    </>
  );
}

const Box = ({ title, aside, children }: { title: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode }) => (
  <div className="flex flex-col rounded-2xl border border-light/[0.06] bg-light/[0.05] px-3.5 py-3">
    <div className="flex items-baseline justify-between gap-3 pb-1">
      <p className="text-xs text-soft-light first-letter:uppercase">{title}</p>
      {aside && <p className="shrink-0 text-xs text-soft-light">{aside}</p>}
    </div>
    {children}
  </div>
);

/** One group as an accordion: the same shape for every list of products. Opens with a short slide. */
function GroupBox({ name, meta, open, children }: { name: string; meta: React.ReactNode; open?: boolean; children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(!!open);
  return (
    <div className="border-t border-light/[0.06]">
      <button type="button" onClick={() => setIsOpen(!isOpen)} aria-expanded={isOpen} className="flex w-full cursor-pointer items-center justify-between gap-2 py-2.5 text-left text-sm font-medium">
        <span>{name}</span>
        <span className="flex items-center gap-1 text-xs font-normal text-soft-light">
          {meta} <IconChevronRight size={14} className={clsx("transition-transform duration-200", isOpen && "rotate-90")} />
        </span>
      </button>
      <div className={clsx("grid transition-[grid-template-rows] duration-200 ease-out", isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="overflow-hidden">{children}</div>
      </div>
    </div>
  );
}

const byFamily = <T extends { family?: string }>(rows: T[]) => [...rows].sort((a, b) => (a.family ?? "~").localeCompare(b.family ?? "~"));
/** The family's name above its products, only when it holds more than one: a family of a single product is just noise. */
const captionOf = (rows: { family?: string }[]) => {
  const size = new Map<string | undefined, number>();
  for (const r of rows) size.set(r.family, (size.get(r.family) ?? 0) + 1);
  return (j: number) => (rows[j].family !== rows[j - 1]?.family && (size.get(rows[j].family) ?? 0) > 1 ? rows[j].family ?? "Sin familia" : null);
};
const FamilyCaption = ({ label }: { label: string | null }) =>
  label ? <p className="pt-1 text-[11px] uppercase tracking-wide text-soft-light">{label}</p> : null;

const STORE_DOT: Record<BusinessBranch, string> = { "la-fria": "bg-sky-400", colon: "bg-emerald-400" };
/** A store's mark (its own colour everywhere) glued to the figure, so a number never travels without its store. */
const Store = ({ branch, children }: { branch: BusinessBranch; children: React.ReactNode }) => (
  <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
    <span className={clsx("size-2 shrink-0 self-center rounded-full", STORE_DOT[branch])} />
    <span className="text-soft-light">{BUSINESS_BRANCH_MAP[branch].title}</span>
    {children}
  </span>
);
const StockFigure = ({ stock }: { stock: number }) => (stock <= 0 ? <b className="font-semibold text-error">agotado</b> : <b className={clsx("font-semibold", stockTone(stock))}>{num(stock)}</b>);

/** What is not urgent hides behind one line, with the same slide as the groups. */
function Folded({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(!open)} className="flex cursor-pointer items-center gap-1 py-2 text-xs text-primary">
        {open ? "Ocultar los que están bien" : label} <IconChevronRight size={14} className={clsx("transition-transform duration-200", open && "rotate-90")} />
      </button>
      <div className={clsx("grid transition-[grid-template-rows] duration-200 ease-out", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="overflow-hidden">{children}</div>
      </div>
    </>
  );
}

/** A long list by her groups and families: each group is an accordion; with `attention`, only what needs action shows first. */
function Grouped<T extends { group?: string; family?: string }>({ items, total, render, attention }: { items: T[]; total: number; render: (item: T) => React.ReactNode; attention?: (item: T) => boolean }) {
  const groups = new Map<string, T[]>();
  for (const p of items) groups.set(p.group ?? "Sin grupo", [...(groups.get(p.group ?? "Sin grupo") ?? []), p]);
  if (groups.size < 2 && items.length <= 6) return <Rows items={items} total={total} first={6} render={render} />;
  const list = [...groups]
    .map(([n, r]) => {
      const urgent = attention ? r.filter(attention) : r;
      return { name: n, urgent: byFamily(urgent), rest: byFamily(attention ? r.filter((x) => !attention(x)) : []) };
    })
    .sort((a, b) => b.urgent.length - a.urgent.length);
  const lines = (rows: T[]) => {
    const caption = captionOf(rows);
    return rows.map((p, j) => (
      <div key={j}>
        <FamilyCaption label={caption(j)} />
        {render(p)}
      </div>
    ));
  };
  return (
    <>
      {list.map(({ name, urgent, rest }, i) => (
        <GroupBox
          key={name}
          name={name}
          meta={attention ? (urgent.length ? <><span className="text-warning">{urgent.length} por atender</span> · {urgent.length + rest.length}</> : <>todo bien · {rest.length}</>) : urgent.length}
          open={list.length === 1 && i === 0}
        >
          {lines(urgent)}
          {rest.length > 0 && <Folded label={`Ver los ${rest.length} que están bien`}>{lines(rest)}</Folded>}
        </GroupBox>
      ))}
      {total > items.length && <p className="text-xs text-soft-light">Hay {total - items.length} más: pide algo más específico.</p>}
    </>
  );
}

const Row = ({ children }: { children: React.ReactNode }) => <div className="border-t border-light/[0.06] py-2.5">{children}</div>;

/** One line for a card that was folded away: what it is, so she knows what she would open. */
function label(card: Card): string {
  switch (card.type) {
    case "cajas": return "Cajas";
    case "productos": return `${card.title} · ${card.total} productos`;
    case "ventas": return `Vendido · ${card.title}`;
    case "faltantes": return `${card.title} · ${BUSINESS_BRANCH_MAP[card.branch].title}`;
    case "pedir": return "Qué pedir";
    case "entradas": return "Dinero que entró";
    case "descuadres": return "Descuadres";
    case "gastos": return "Gastos";
    case "pedidos": return card.title;
    case "precio": return `Cambio de precio · ${cleanName(card.item.name)}`;
    case "precios": return `Precios del pedido · ${card.title}`;
    case "propuesta": return "Borrador de pedido";
    case "deudas": return card.title;
    case "deuda": return `${card.kind === "abono" ? "Abono" : "Deuda"} · ${card.creditor}`;
  }
}

/**
 * Cards of earlier answers fold into one line, so scrolling up never lands in an old table that looks like
 * the current one. A change still waiting for her tap stays open.
 */
export default function AssistantCard({ card, onProposal, onAsk, folded }: { card: Card; onProposal?: (id: string, state: ProposalState) => void; onAsk?: (question: string) => void; folded?: boolean }) {
  const [open, setOpen] = useState(false);
  const waiting = (card.type === "propuesta" || card.type === "precio" || card.type === "precios" || card.type === "deuda") && card.status === undefined;
  // An older card is one line that opens and closes; the latest one, and a change waiting for her, are just there.
  if (folded && !waiting) {
    return (
      <div>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl bg-light/[0.03] px-3.5 py-2.5 text-left text-xs text-soft-light">
          <span className="min-w-0 truncate">{label(card)}</span>
          <span className="flex shrink-0 items-center gap-1 text-primary">
            {open ? "Ocultar" : "Ver"} <IconChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} />
          </span>
        </button>
        <Slide open={open}>
          <div className="pt-2">
            <CardBody card={card} onProposal={onProposal} onAsk={onAsk} />
          </div>
        </Slide>
      </div>
    );
  }
  return <CardBody card={card} onProposal={onProposal} onAsk={onAsk} />;
}

function CardBody({ card, onProposal, onAsk }: { card: Card; onProposal?: (id: string, state: ProposalState) => void; onAsk?: (question: string) => void }) {
  if (card.type === "propuesta") return <Proposal card={card} onChange={onProposal} />;
  if (card.type === "deudas") return <DebtsCard card={card} />;
  if (card.type === "deuda") return <DebtProposal card={card} onChange={onProposal} />;
  if (card.type === "precio") return <PriceProposal card={card} onChange={onProposal} />;
  if (card.type === "precios") return <PricesProposal card={card} onChange={onProposal} />;
  if (card.type === "cajas") return <CashRegisters day={card.day} shifts={card.shifts} />;

  if (card.type === "productos") {
    const needs = (p: (typeof card.items)[number]) => BUSINESS_BRANCHES.some((b) => p.stock[b] !== undefined && p.stock[b]! <= 5);
    return (
      <Box title={card.title} aside={`${card.total} productos`}>
        <Grouped
          items={card.items}
          total={card.total}
          attention={needs}
          render={(p) => {
            const prices = [...new Set(BUSINESS_BRANCHES.flatMap((b) => (p.price[b] === undefined ? [] : [p.price[b]!])))];
            return (
              <Row key={`${p.code}|${p.name}`}>
                <p className="text-sm">{cleanName(p.name)}</p>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-xs">
                  {BUSINESS_BRANCHES.filter((b) => p.stock[b] !== undefined).map((b) => (
                    <Store key={b} branch={b}>
                      <StockFigure stock={p.stock[b]!} />
                      {prices.length > 1 && <span className="text-warning">{cop(p.price[b]!)}</span>}
                    </Store>
                  ))}
                  {prices.length === 1 && <span className="tabular-nums text-soft-light">{cop(prices[0])}</span>}
                </div>
              </Row>
            );
          }}
        />
        <p className="border-t border-light/[0.06] pt-2 text-xs text-soft-light">“Por atender” es agotado o con 5 o menos. Si una tienda no aparece, no encontré su pareja.</p>
      </Box>
    );
  }

  if (card.type === "ventas") {
    const top = Math.max(1, ...card.months.map((m) => m.units));
    return (
      <Box title={`Vendido · ${card.title}`} aside={`${shortDay(card.from)} a ${shortDay(card.to)}`}>
        <div className="grid grid-cols-2 gap-2">
          {(Object.entries(card.units) as [BusinessBranch, number][]).map(([b, units]) => (
            <Row key={b}>
              <p className="text-[11px] text-soft-light">{BUSINESS_BRANCH_MAP[b].title}</p>
              <p className="text-xl font-semibold">{num(units)}</p>
            </Row>
          ))}
        </div>
        {card.months.length > 1 &&
          card.months.map((m) => (
            <div key={m.month} className="flex items-center gap-2 text-xs">
              <span className="w-14 shrink-0 text-soft-light">{monthName(m.month)}</span>
              <span className="h-2 flex-1">
                <span className="block h-2 rounded-full bg-primary" style={{ width: `${Math.max(2, (m.units / top) * 100)}%` }} />
              </span>
              <span className="w-12 shrink-0 text-right">{num(m.units)}</span>
            </div>
          ))}
        <Grouped
          items={card.items}
          total={card.items.length}
          render={(p) => (
            <div key={`${p.code}|${p.name}`} className="flex justify-between gap-3 py-1 text-sm">
              <span className="min-w-0">{p.name}</span>
              <span className="shrink-0 font-semibold">{num(p.total)}</span>
            </div>
          )}
        />
      </Box>
    );
  }

  if (card.type === "faltantes") {
    return (
      <Box title={`${card.title} · ${BUSINESS_BRANCH_MAP[card.branch].title}`} aside={`${card.total} productos`}>
        <Grouped
          items={card.items}
          total={card.total}
          render={(p) => (
            <Row key={p.code}>
              <p className="text-sm">{p.name}</p>
              <p className="text-xs text-soft-light">
                <span className={clsx("font-semibold", stockTone(p.stock))}>{p.stock <= 0 ? "Agotado" : `Quedan ${num(p.stock)}`}</span>
                {" · "}mínimo {num(p.min)}
                {p.weekly >= 0.5 && ` · vende ${num(Math.max(1, p.weekly))} por semana`}
              </p>
            </Row>
          )}
        />
        <MoreLink href={`/${card.branch}/dashboard/minimos`}>Ver en Mínimos</MoreLink>
      </Box>
    );
  }

  if (card.type === "pedir") {
    // A card saved on the device before stores were joined has no `parts`: not shown, ask again.
    if (!card.groups.every((g) => Array.isArray(g.totals))) return null;
    return (
      <Box title="Conviene pedir">
        {card.groups.map((g, gi) => {
          const items = byFamily(g.items);
          const caption = captionOf(items);
          return (
            <GroupBox key={g.name} name={g.name} meta={g.totals.map((p) => `${BUSINESS_BRANCH_MAP[p.branch].title} ${p.total}`).join(" · ")} open={card.groups.length === 1 && gi === 0}>
              {items.map((p, j) => (
                <div key={p.stores.map((s) => `${s.branch}:${s.code}`).join("|")}>
                  <FamilyCaption label={caption(j)} />
                  <Row>
                    <p className="text-sm">{p.name}</p>
                    <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-xs">
                      {p.stores.map((x) => (
                        <Store key={x.branch} branch={x.branch}>
                          <StockFigure stock={x.stock} />
                          {x.need > 0 ? (
                            <span className="text-[11px] text-soft-light/70">sugerido {num(x.need)}</span>
                          ) : (
                            <span className="text-success">✓</span>
                          )}
                        </Store>
                      ))}
                    </div>
                  </Row>
                </div>
              ))}
              {onAsk && (
                <button type="button" onClick={() => onAsk(`Arma el pedido del grupo ${g.name}, en las dos tiendas`)} className="flex items-center gap-1 py-2 text-xs text-primary">
                  Preparar pedido de este grupo <IconChevronRight size={14} />
                </button>
              )}
            </GroupBox>
          );
        })}
        <p className="border-t border-light/[0.06] pt-2 text-xs text-soft-light">«Sugerido» es lo que conviene pedir para cubrir unas 6 semanas de ventas (con la temporada). El stock mostrado es el de hoy; no se cuenta lo que ya viene en camino o está en un borrador.</p>
      </Box>
    );
  }

  if (card.type === "entradas") {
    const notes = [
      !card.open && (!card.only || card.only === "dolares") && "Los dólares ya van incluidos en las ventas en pesos.",
      card.openToday > 0 && `Hoy hay ${card.openToday} cajas trabajando: sus dólares se suman cuando cierren.`,
    ].filter(Boolean);
    const footer = (
      <>
        {notes.length > 0 && <p className="border-t border-light/[0.06] py-2 text-xs text-soft-light">{notes.join(" ")}</p>}
        {card.leftOpen > 0 && (
          <p className="border-t border-light/[0.06] py-2 text-xs text-warning">
            {card.leftOpen === 1 ? "1 turno de otro día quedó sin cerrar" : `${card.leftOpen} turnos de otros días quedaron sin cerrar`}: faltan sus dólares.
          </p>
        )}
      </>
    );

    if (card.only === "dolares") {
      const counted = card.rows.flatMap((r) => (r.dollars ? [r.dollars] : []));
      return (
        <Box title={`Dólares ${period(card.from, card.to)}`}>
          {counted.length > 1 && (
            <div className="border-t border-light/[0.06] py-3">
              <p className="text-3xl font-semibold tabular-nums">US$ {decimals(counted.reduce((sum, d) => sum + d.usd, 0))}</p>
              <p className="text-base tabular-nums text-light/85">{cop(counted.reduce((sum, d) => sum + d.cop, 0))} en pesos</p>
            </div>
          )}
          {card.rows.map((r) => (
            <div key={r.branch} className="border-t border-light/[0.06] py-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm font-semibold">{r.label}</p>
                {r.dollars ? (
                  <p className="text-lg font-semibold tabular-nums">US$ {decimals(r.dollars.usd)}</p>
                ) : (
                  <p className="text-sm text-soft-light">Sin cierres todavía</p>
                )}
              </div>
              {r.dollars && r.dollars.usd > 0 && (
                <>
                  <p className="text-right text-sm tabular-nums text-light/85">{cop(r.dollars.cop)} en pesos</p>
                  <p className="pt-1 text-xs tabular-nums text-soft-light">{r.dollars.rates.map((d) => `${decimals(d.usd)} a ${num(d.rate)}`).join(" · ")}</p>
                </>
              )}
            </div>
          ))}
          {footer}
        </Box>
      );
    }

    return (
      <Box title={card.open ? "Lo que llevan las cajas abiertas" : `Entró ${period(card.from, card.to)}`}>
        {card.rows.map((r) => (
          <div key={`${r.branch}|${r.label}`} className="border-t border-light/[0.06] py-2.5">
            <p className="pb-1 text-sm font-semibold">{card.open ? `${BUSINESS_BRANCH_MAP[r.branch].title} · ${r.label}` : r.label}</p>
            {METHOD_LABELS.filter(([key]) => (card.only ? METHODS_OF[card.only].includes(key) : r.money[key] !== 0 || key === "pesos")).map(([key, label, format]) => (
              <MoneyLine key={key} label={label} value={format(r.money[key])} />
            ))}
            {r.dollars && <MoneyLine label="Dólares" value={`US$ ${decimals(r.dollars.usd)} (${cop(r.dollars.cop)})`} />}
          </div>
        ))}
        {footer}
      </Box>
    );
  }

  if (card.type === "descuadres") {
    return (
      <Box title={`Descuadres ${period(card.from, card.to)}`}>
        <Rows
          items={card.people}
          render={(p) => (
            <Row key={p.name}>
              <div className="flex justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm">{p.name}</p>
                  <p className="text-xs text-soft-light">
                    {p.off} de {p.shifts} turnos{p.bank > 0 && ` · ${p.bank} en punto o pago móvil`}
                  </p>
                </div>
                <div className="shrink-0 text-right text-sm font-medium tabular-nums">
                  {p.short < 0 && <p className="text-error">{signedCop(p.short)}</p>}
                  {p.over > 0 && <p className="text-warning">{signedCop(p.over)}</p>}
                </div>
              </div>
            </Row>
          )}
        />
      </Box>
    );
  }

  if (card.type === "gastos") {
    return (
      <Box title={`Gastos ${period(card.from, card.to)}`} aside={`${card.total}`}>
        <Rows
          items={card.rows}
          total={card.total}
          render={(e) => (
            <Row key={`${e.day}|${e.branch}|${e.description}|${e.amount}|${e.cashier}`}>
              <div className="flex justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm">{e.description}</p>
                  <p className="text-xs text-soft-light">
                    {BUSINESS_BRANCH_MAP[e.branch].title} · {e.cashier}
                    {card.from !== card.to && ` · ${shortDay(e.day)}`}
                  </p>
                </div>
                <p className="shrink-0 text-sm tabular-nums">{e.currency === "COP" ? cop(e.amount) : `${e.currency === "BS" ? "Bs" : "US$"} ${decimals(e.amount)}`}</p>
              </div>
            </Row>
          )}
        />
      </Box>
    );
  }

  return (
    <Box title={card.title} aside={`${card.orders.length}`}>
      <Rows
        items={card.orders}
        render={(o) => {
          const status = ORDER_STATUS_MAP[o.status as OrderStatus];
          return <OrderRow key={o.id} id={o.id} title={o.ref ? `#${o.ref} ${o.supplier}` : o.supplier || "Sin proveedor"} detail={`${o.lines} productos · ${shortDay(o.date)}${o.differences ? ` · ${o.differences} con diferencias` : ""}`} chip={status} />;
        }}
      />
    </Box>
  );
}

/** Sign in words and color: red alone is easy to miss, and the brand color is already pink. */
const Amount = ({ label, diff, value }: { label: string; diff: number; value: string }) => (
  <span className="block text-right">
    <span className={clsx("block text-sm font-medium tabular-nums", diff < 0 ? "text-error" : "text-warning")}>{value}</span>
    <span className="block text-[11px] text-soft-light">
      {diff < 0 ? "falta" : "sobra"} en {label.toLowerCase()}
    </span>
  </span>
);

function CashRegisters({ day, shifts }: { day: string; shifts: DayShiftSummary[] }) {
  const href = (s: DayShiftSummary) => `/${s.branch}/dashboard/cuadre-de-cajas/${s.id}/revision`;
  const isOff = (s: DayShiftSummary) => s.balanced === false || s.bank.length > 0;
  const date = new Date(`${day}T12:00:00Z`).toLocaleDateString("es-VE", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
  return (
    <Box title={`Cajas del ${date}`}>
      {BUSINESS_BRANCHES.map((b) => {
        const mine = shifts.filter((s) => s.branch === b);
        if (!mine.length) return null;
        const checked = mine.filter((s) => s.status === "CHECKED");
        const good = checked.filter((s) => !isOff(s));
        const rest = mine
          .filter((s) => s.status !== "CHECKED" || isOff(s))
          .sort((x, y) => Math.abs(y.diff ?? 0) - Math.abs(x.diff ?? 0));
        return (
          <div key={b} className="pt-2">
            <p className="flex items-baseline justify-between gap-3 pb-1">
              <span className="text-sm font-semibold">{BUSINESS_BRANCH_MAP[b].title}</span>
              {checked.length > 0 && (
                <span className="text-xs text-soft-light">
                  {good.length} de {checked.length} cuadran
                </span>
              )}
            </p>
            {rest.map((s) => (
              <Link key={s.id} href={href(s)} className="flex items-center justify-between gap-3 border-t border-light/[0.06] py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-sm">{s.short ?? s.cashier}</span>
                  <span className="block text-xs text-soft-light">
                    Caja {s.checkout_number}, {s.opened ?? "--"} a {s.closed ?? "sin cerrar"}
                  </span>
                  {s.punto_day && (
                    <span className="mt-1 block">
                      <PuntoDayChip day={s.punto_day} compact />
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 flex-col gap-1">
                  {s.status !== "CHECKED" ? (
                    <span className={clsx("text-xs", s.closed ? "text-warning" : "text-soft-light")}>{s.closed ? "Por revisar" : "Abierta"}</span>
                  ) : (
                    <>
                      {s.balanced === false && <Amount label="Efectivo" diff={s.diff ?? 0} value={signedCop(s.diff ?? 0)} />}
                      {s.bank.map((x) => (
                        <Amount key={x.label} label={x.label} diff={x.diff} value={signedBs(x.diff)} />
                      ))}
                    </>
                  )}
                </span>
              </Link>
            ))}
            {bankCrosses(mine).map((x) => (
              <p key={x.punto.id} className="border-t border-light/[0.06] py-2.5 text-xs text-warning">
                {crossText(x)}
              </p>
            ))}
            {good.length > 0 && (
              <details className="group border-t border-light/[0.06] py-2.5 text-xs text-soft-light">
                <summary className="flex cursor-pointer list-none items-center gap-2">
                  <IconCheck size={16} className="shrink-0 text-success" />
                  {good.length === 1 ? "1 turno cuadra" : `${good.length} turnos cuadran`}
                  <IconChevronDown size={14} className="transition-transform group-open:rotate-180" />
                </summary>
                {good.map((s) => (
                  <Link key={s.id} href={href(s)} className="flex justify-between gap-3 pl-6 pt-2">
                    <span>{s.short ?? s.cashier}</span>
                    <span>
                      Caja {s.checkout_number}, {s.opened ?? "--"} a {s.closed ?? "sin cerrar"}
                    </span>
                  </Link>
                ))}
              </details>
            )}
          </div>
        );
      })}
    </Box>
  );
}

const MoreLink = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link href={href} className="flex items-center gap-1 text-xs text-primary">
    {children} <IconChevronRight size={14} />
  </Link>
);

function OrderRow({ id, title, detail, chip }: { id: string; title: string; detail: string; chip: (typeof ORDER_STATUS_MAP)[OrderStatus] }) {
  const branch = window.location.pathname.split("/")[1];
  return (
    <Link href={`/${branch}/dashboard/pedidos/${id}`} className="flex items-center justify-between gap-2 border-t border-light/[0.06] py-2.5">
      <span className="min-w-0">
        <span className="block truncate text-sm">{title}</span>
        <span className="block text-xs text-soft-light">{detail}</span>
      </span>
      <Chip size="sm" variant="flat" color={chip.color}>
        {chip.title}
      </Chip>
    </Link>
  );
}
