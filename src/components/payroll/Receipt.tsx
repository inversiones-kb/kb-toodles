import type { Line } from "@/lib/payroll-period";
import { copMoney, payRows, toPay } from "@/utils/pay-explain";

// One person's pay slip for a CLOSED quincena, made only from the saved line (never recomputed). It is sized to go inside the cash envelope (16 x 8.8 cm,
// landscape; the envelope is 16.5 x 10) and three of them fill a letter sheet, cut along the dashed line. Plain CSS (RECEIPT_CSS) instead of Tailwind so the same
// markup prints from the app, from the preview file and from a headless browser.

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const WEEKDAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MARK: Record<string, { text: string; cls: string }> = {
  P: { text: "Vino", cls: "ok" },
  S: { text: "Otro turno", cls: "out" },
  A: { text: "Falta", cls: "no" },
  J: { text: "Just.", cls: "jus" },
  R: { text: "Descanso", cls: "rest" },
  W: { text: "Extra", cls: "ok" },
};
const SHIFT_TEXT: Record<string, string> = { MORNING: "Mañana", AFTERNOON: "Tarde", FULL: "Completo" };
// Short names inside the calendar boxes (the full word does not fit); the legend under the calendar spells out the ones used.
const SHORT: Record<string, string> = { MORNING: "Mañana", AFTERNOON: "Tarde", FULL: "Compl." };
// Legend under the calendar: one swatch per kind of day that appears in this receipt (class -> what it means). Abbreviations are spelled out in the text.
const LEGEND: Record<string, string> = { ok: "Su turno", out: "Otro turno", no: "Falta", jus: "Just. = falta justificada", rest: "Descanso" };
const titleCase = (n: string) => n.toLowerCase().replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toUpperCase());
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "16 al 31 de diciembre de 2026" */
export const periodText = (dates: string[]) => {
  const [a, b] = [dates[0], dates[dates.length - 1]];
  return `${Number(a.slice(8))} al ${Number(b.slice(8))} de ${MONTHS[Number(b.slice(5, 7)) - 1]} de ${b.slice(0, 4)}`;
};
const longDate = (iso: string) => `${Number(iso.slice(8, 10))} de ${MONTHS[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;

export function Receipt({ l, dates, store, closedAt, rehearsal, today }: { l: Line; dates: string[]; store: string; closedAt?: string; rehearsal?: boolean; today?: string }) {
  const rows = payRows(l, { brief: true });
  const m = Object.values(l.marks ?? {});
  const n = (k: string) => m.filter((v) => v === k).length;
  const worked = n("P") + n("S") + n("W");
  const counts = [plural(worked, "día trabajado", "días trabajados"), plural(n("A"), "falta", "faltas"), plural(n("J"), "falta justificada", "faltas justificadas"), plural(n("R"), "descanso", "descansos")].filter((t) => !t.startsWith("0 "));
  const used = new Set(dates.map((d) => { const mk = l.marks?.[d]; return mk ? (mk === "W" ? "ok" : MARK[mk]?.cls) : ""; }));
  const legend = Object.entries(LEGEND).filter(([k]) => used.has(k)) as [string, string][];
  const abbr = l.shift === "FULL" || (l.partials ?? []).some((x) => x.shift === "FULL") ? "Compl. = turno completo" : "";
  const pay = toPay(l);
  const rounded = pay !== l.net;
  const foot = closedAt ? `Quincena cerrada el ${longDate(closedAt.slice(0, 10))}` : today ? `Emitido el ${longDate(today)}` : "";
  return (
    <section className="rc">
      <header className="rc-head">
        <div className="rc-brand">Inversiones K.B. · {store}</div>
        <div className="rc-period">Recibo de pago · quincena del {periodText(dates)}</div>
      </header>
      {rehearsal && <div className="rc-test">COPIA DE ENSAYO · NO ES UN RECIBO REAL</div>}
      <div className="rc-body">
        <div className="rc-left">
          <div className="rc-name">{titleCase(l.name)}</div>
          <div className="rc-id">
            {l.doc ? `C.I. ${l.doc} · ` : ""}Turno {(SHIFT_TEXT[l.shift] ?? l.shift).toLowerCase()} · Sueldo {copMoney(l.salary)} al mes
          </div>
          <div className="rc-cal">
            {dates.map((d) => {
              const mk = l.marks?.[d];
              const part = (l.partials ?? []).find((x) => x.date === d);
              // A worked day carries the name of the shift worked that day (their own, or the other one when it is violet).
              const worked = mk === "P" || mk === "S" || mk === "W";
              const info = mk ? { ...MARK[mk], ...(worked && mk !== "W" ? { text: SHORT[part?.shift ?? l.shift] ?? l.shift } : {}) } : undefined;
              return (
                <div key={d} className={"rc-day " + (info?.cls ?? "none")}>
                  <span className="rc-wd">{WEEKDAYS[new Date(d + "T12:00:00Z").getUTCDay()]}</span>
                  <span className="rc-dn">{Number(d.slice(8))}</span>
                  <span className="rc-mk">{info ? info.text : d === today ? "Hoy" : "—"}</span>
                </div>
              );
            })}
          </div>
          <div className="rc-counts">{counts.join(" · ")}</div>
          <div className="rc-legend">
            {legend.map(([k, v]) => (
              <span key={k}>
                <i className={"rc-sw " + k} />
                {v}
              </span>
            ))}
            {abbr && <span>{abbr}</span>}
          </div>
          {l.events.filter((e) => e.type === "INCIDENT").map((e, i) => (
            <div key={i} className="rc-warn">
              <strong>Llamado de atención</strong> · {e.date.slice(8)}/{e.date.slice(5, 7)}: {e.note}
            </div>
          ))}
          <div className="rc-rule">Los descansos están incluidos en la base: no se descuentan ni se pagan aparte. Cada día vale el sueldo al mes entre 30; la quincena paga 15 días. La falta sin justificar descuenta un día.</div>
        </div>
        <div className="rc-right">
          <table className="rc-t">
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>
                    <div className="rc-lab">{r.label}</div>
                    {r.sub && <div className="rc-det">{r.sub}</div>}
                  </td>
                  <td className={"rc-amt " + (i === 0 || r.amount === 0 ? "" : r.amount > 0 ? "plus" : "minus")}>{i === 0 || r.amount === 0 ? copMoney(Math.abs(r.amount)) : (r.amount > 0 ? "+" : "−") + copMoney(Math.abs(r.amount))}</td>
                </tr>
              ))}
              {rounded && (
                <tr className="rc-calc">
                  <td><div className="rc-lab">Redondeo al $1.000</div><div className="rc-det">Neto calculado {copMoney(l.net)}</div></td>
                  <td className={"rc-amt " + (pay > l.net ? "plus" : "minus")}>{(pay > l.net ? "+" : "−") + copMoney(Math.abs(pay - l.net))}</td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="rc-net">
            <span>{(l.advances ?? 0) > 0 ? "Saldo a pagar" : "Total a pagar"}</span>
            <strong>{copMoney(pay)}</strong>
          </div>
        </div>
      </div>
      <div className="rc-foot">Recibo informativo{foot ? " · " + foot : ""}</div>
    </section>
  );
}

/** Three slips to a letter sheet. */
export function ReceiptSheets({ slips }: { slips: React.ReactNode[] }) {
  const pages: React.ReactNode[][] = [];
  for (let i = 0; i < slips.length; i += 3) pages.push(slips.slice(i, i + 3));
  return (
    <>
      {pages.map((p, i) => (
        <div key={i} className="rc-page">
          {p}
        </div>
      ))}
    </>
  );
}

export const RECEIPT_CSS = `
@page { size: letter; margin: 0 }
.rc-sheet{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.rc-page{box-sizing:border-box;width:21.59cm;height:27.94cm;padding:.77cm 2.8cm;background:#fff;page-break-after:always;break-after:page;overflow:hidden}
.rc-page:last-child{page-break-after:auto;break-after:auto}
.rc{box-sizing:border-box;width:16cm;height:8.8cm;padding:.3cm .4cm .25cm;border:1px dashed #888;position:relative;display:flex;flex-direction:column;overflow:hidden;background:#fff}
.rc-head{display:flex;justify-content:space-between;align-items:baseline;border-bottom:1.5px solid #111;padding-bottom:.1cm}
.rc-brand{font-size:12.5pt;font-weight:800;letter-spacing:-.01em}
.rc-period{font-size:7.8pt;color:#444}
.rc-test{position:absolute;top:.08cm;left:0;right:0;text-align:center;font-weight:700;letter-spacing:.1em;font-size:6pt;color:#b42318}
.rc-body{display:flex;gap:.45cm;flex:1;margin-top:.15cm;min-height:0}
.rc-left{width:8.3cm;flex:none;min-width:0;display:flex;flex-direction:column}
.rc-right{flex:1;display:flex;flex-direction:column;min-width:0}
.rc-name{font-size:12.5pt;font-weight:800;line-height:1.1}
.rc-id{font-size:7.6pt;color:#444;margin:.05cm 0 .12cm}
.rc-cal{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:.07cm}
.rc-day{min-width:0;overflow:hidden;border:1px solid #bbb;border-radius:.1cm;display:flex;flex-direction:column;align-items:center;padding:.08cm 0 .06cm;line-height:1.1}
.rc-wd{font-size:5.6pt;color:#666;text-transform:uppercase}
.rc-dn{font-size:10.5pt;font-weight:800}
.rc-mk{font-size:5.4pt;font-weight:600;white-space:nowrap}
.rc-day.ok{background:#e6f4ea;border-color:#34a853}
.rc-day.no{background:#fde8e8;border-color:#d93025;color:#8a1c14}
.rc-day.jus{background:#fff4d6;border-color:#e0a100}
.rc-day.out{background:#efe7fb;border-color:#8e5bd6;color:#3c1f73}
.rc-day.rest{background:#e8eefc;border-color:#5b7fd6}
.rc-day.rest .rc-mk{font-size:5pt;letter-spacing:-.01em}
.rc-day.none{color:#999;background:#f5f5f5}
.rc-counts{margin-top:.15cm;font-size:7.6pt;color:#333}
.rc-warn{margin-top:.12cm;padding:.08cm .15cm;border:1px solid #b45309;border-radius:.12cm;background:#fff7ed;font-size:7.4pt;line-height:1.25;color:#7c2d12}
.rc-rule{margin-top:auto;font-size:6.2pt;color:#777;line-height:1.25}
.rc-t{width:100%;border-collapse:collapse}
.rc-t td{padding:.035cm 0;border-bottom:1px solid #ddd;vertical-align:top}
.rc-lab{font-size:8.5pt;font-weight:600;line-height:1.15}
.rc-det{font-size:6.6pt;color:#666;margin-top:.01cm;line-height:1.2}
.rc-amt{text-align:right;white-space:nowrap;font-size:9pt;font-weight:700;font-variant-numeric:tabular-nums;padding-left:.2cm}
.rc-amt.plus{color:#1e7e34}.rc-amt.minus{color:#b42318}
.rc-net{margin-top:auto;display:flex;justify-content:space-between;align-items:center;padding:.09cm .25cm;border:2px solid #111;border-radius:.2cm;font-size:9.5pt;font-weight:700}
.rc-net strong{font-size:17pt;letter-spacing:-.01em;font-variant-numeric:tabular-nums}
.rc-foot{margin-top:.12cm;text-align:right;font-size:6.5pt;color:#777}
.rc-legend{margin-top:.1cm;display:flex;flex-wrap:wrap;gap:.05cm .3cm;font-size:6pt;color:#444}
.rc-legend span{display:inline-flex;align-items:center;gap:.1cm}
.rc-sw{display:inline-block;width:.3cm;height:.3cm;border-radius:.07cm;border:1px solid #bbb}
.rc-sw.ok{background:#e6f4ea;border-color:#34a853}.rc-sw.out{background:#efe7fb;border-color:#8e5bd6}.rc-sw.no{background:#fde8e8;border-color:#d93025}.rc-sw.jus{background:#fff4d6;border-color:#e0a100}.rc-sw.rest{background:#e8eefc;border-color:#5b7fd6}
`;
