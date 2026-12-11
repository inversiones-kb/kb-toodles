"use client";

import { BUSINESS_BRANCH_MAP, BUSINESS_BRANCHES, type BusinessBranch } from "@/types/businessBranch.types";
import type { Card, ProposalState } from "@/utils/assistant";
import PriceProposal from "@/components/assistant/PriceProposal";
import PricesProposal from "@/components/assistant/PricesProposal";
import Proposal from "@/components/assistant/Proposal";
import { METHODS_OF } from "@/utils/cash-methods";
import { cleanName } from "@/utils/orders.utils";
import { type DayShiftSummary, signedBs, signedCop } from "@/utils/today";
import { ORDER_STATUS_MAP, type OrderStatus } from "@/validations/purchase-order.validations";
import { Chip } from "@heroui/react";
import { IconCheck, IconChevronDown, IconChevronRight } from "@tabler/icons-react";
import clsx from "clsx";
import Link from "next/link";
import { useState } from "react";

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

const Row = ({ children }: { children: React.ReactNode }) => <div className="border-t border-light/[0.06] py-2.5">{children}</div>;

/** One line for a card that was folded away: what it is, so she knows what she would open. */
function label(card: Card): string {
  switch (card.type) {
    case "cajas": return "Cajas";
    case "productos": return `${card.title} · ${card.total} productos`;
    case "ventas": return `Vendido · ${card.title}`;
    case "faltantes": return `${card.title} · ${BUSINESS_BRANCH_MAP[card.branch].title}`;
    case "pedir": return `Qué pedir · ${BUSINESS_BRANCH_MAP[card.branch].title}`;
    case "entradas": return "Dinero que entró";
    case "descuadres": return "Descuadres";
    case "gastos": return "Gastos";
    case "pedidos": return card.title;
    case "precio": return `Cambio de precio · ${cleanName(card.item.name)}`;
    case "precios": return `Precios del pedido · ${card.title}`;
    case "propuesta": return "Borrador de pedido";
  }
}

/**
 * Cards of earlier answers fold into one line, so scrolling up never lands in an old table that looks like
 * the current one. A change still waiting for her tap stays open.
 */
export default function AssistantCard({ card, onProposal, onAsk, folded }: { card: Card; onProposal?: (id: string, state: ProposalState) => void; onAsk?: (question: string) => void; folded?: boolean }) {
  const [open, setOpen] = useState(false);
  const waiting = (card.type === "propuesta" || card.type === "precio" || card.type === "precios") && card.status === undefined;
  if (folded && !open && !waiting) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl bg-light/[0.03] px-3.5 py-2.5 text-left text-xs text-soft-light">
        <span className="min-w-0 truncate">{label(card)}</span>
        <span className="flex shrink-0 items-center gap-1 text-primary">
          Ver <IconChevronDown size={14} />
        </span>
      </button>
    );
  }
  return <CardBody card={card} onProposal={onProposal} onAsk={onAsk} />;
}

function CardBody({ card, onProposal, onAsk }: { card: Card; onProposal?: (id: string, state: ProposalState) => void; onAsk?: (question: string) => void }) {
  if (card.type === "propuesta") return <Proposal card={card} onChange={onProposal} />;
  if (card.type === "precio") return <PriceProposal card={card} onChange={onProposal} />;
  if (card.type === "precios") return <PricesProposal card={card} onChange={onProposal} />;
  if (card.type === "cajas") return <CashRegisters day={card.day} shifts={card.shifts} />;

  if (card.type === "productos") {
    const stores = BUSINESS_BRANCHES.filter((b) => card.items.some((p) => p.stock[b] !== undefined));
    const columns = { gridTemplateColumns: `minmax(0,1fr) repeat(${stores.length}, 3.75rem)` };
    return (
      <Box title={card.title} aside={`${card.total} productos`}>
        <div className="grid gap-2 pb-1 text-right text-xs text-soft-light" style={columns}>
          <span />
          {stores.map((b) => (
            <span key={b}>{BUSINESS_BRANCH_MAP[b].title}</span>
          ))}
        </div>
        <Rows
          items={card.items}
          total={card.total}
          first={4}
          render={(p) => {
            const prices = [...new Set(BUSINESS_BRANCHES.flatMap((b) => (p.price[b] === undefined ? [] : [p.price[b]!])))];
            return (
              <Row key={`${p.code}|${p.name}`}>
                <div className="grid items-center gap-2" style={columns}>
                  <div className="min-w-0">
                    <p className="text-sm">{cleanName(p.name)}</p>
                    <p className={clsx("text-xs tabular-nums", prices.length > 1 ? "text-warning" : "text-soft-light")}>
                      {prices.length > 1 ? `Precio distinto: ${stores.map((b) => `${BUSINESS_BRANCH_MAP[b].title} ${cop(p.price[b]!)}`).join(", ")}` : cop(prices[0])}
                    </p>
                  </div>
                  {stores.map((b) => (
                    <p key={b} className={clsx("text-right text-base font-semibold tabular-nums", p.stock[b] === undefined ? "text-soft-light" : stockTone(p.stock[b]!))}>
                      {p.stock[b] === undefined ? "—" : p.stock[b]! <= 0 ? <span className="text-xs font-medium">agotado</span> : num(p.stock[b]!)}
                    </p>
                  ))}
                </div>
              </Row>
            );
          }}
        />
        {stores.length > 1 && <p className="border-t border-light/[0.06] pt-2 text-xs text-soft-light">Las dos tiendas se unen por nombre y precio parecidos. “—” es que no encontré su pareja.</p>}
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
        <Rows
          items={card.items}
          first={5}
          render={(p) => (
            <div key={`${p.code}|${p.name}`} className="flex justify-between gap-3 text-sm">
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
        <Rows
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
    return (
      <Box title={`Conviene pedir · ${BUSINESS_BRANCH_MAP[card.branch].title}`}>
        {card.groups.map((g) => (
          <div key={g.name} className="flex flex-col gap-1.5">
            <p className="text-xs text-soft-light">
              {g.name} · {g.total} productos
            </p>
            <Rows
              items={g.items}
              first={card.groups.length > 1 ? 3 : 8}
              render={(p) => (
                <Row key={p.code}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm">{p.name}</p>
                      <p className={clsx("text-xs", stockTone(p.stock))}>{p.stock <= 0 ? "Agotado" : `Quedan ${num(p.stock)}`}</p>
                    </div>
                    <p className="shrink-0 text-right text-sm">
                      <span className="text-[11px] text-soft-light">pedir </span>
                      <span className="font-semibold">{num(p.need)}</span>
                    </p>
                  </div>
                </Row>
              )}
            />
          </div>
        ))}
        {onAsk && (
          <button type="button" onClick={() => onAsk(`Arma el pedido de lo que conviene pedir en ${BUSINESS_BRANCH_MAP[card.branch].title}`)} className="flex items-center gap-1 self-start text-xs text-primary">
            Armar el pedido <IconChevronRight size={14} />
          </button>
        )}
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
            {good.length > 0 && (
              <p className="flex gap-2 border-t border-light/[0.06] py-2.5 text-xs text-soft-light">
                <IconCheck size={16} className="shrink-0 text-success" />
                <span>
                  {good.map((s, i) => (
                    <span key={s.id}>
                      {i > 0 && ", "}
                      <Link href={href(s)}>
                        {s.short ?? s.cashier} (caja {s.checkout_number})
                      </Link>
                    </span>
                  ))}
                </span>
              </p>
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
