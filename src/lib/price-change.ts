import { adminDb } from "@/config/firebase-admin";
import { adnArmWrites, adnQuery, adnWrite } from "@/lib/adn";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { type Factors, planPrice, type PriceValues, same, samePrices } from "@/utils/price-change";

// The only place the app writes to ADN: one product's price and name, confirmed by
// an admin. The previous values are saved first, in `price_changes`, so it can be undone.

const COLLECTION = "price_changes";
const WHERE = "PRE_UGR_PDT_CODIGO = ? AND PRE_UGR_UND_ID = 'UND' AND PRE_PLT_LISTA = 'A'";
// Each update only happens if the row is still exactly as it was read.
const SET_PRICE = `UPDATE adn_precios SET PRE_PRECIOCOP = ?, PRE_PRECIO = ?, PRE_PRECIOUSD = ? WHERE ${WHERE} AND PRE_PRECIOCOP = ? AND PRE_PRECIO = ? AND PRE_PRECIOUSD = ?`;
const SET_NAME = "UPDATE adn_productos SET PDT_DESCRIPCION = ? WHERE PDT_CODIGO = ? AND BINARY PDT_DESCRIPCION = BINARY ?";

export async function readPrice(branch: BusinessBranch, code: string): Promise<PriceValues> {
  const rows = await adnQuery(
    branch,
    `SELECT CAST(PRE_PRECIO AS DOUBLE) p, CAST(PRE_PRECIOCOP AS DOUBLE) cop, CAST(PRE_PRECIOUSD AS DOUBLE) usd, PDT_DESCRIPCION name
     FROM adn_precios JOIN adn_productos ON PDT_CODIGO = PRE_UGR_PDT_CODIGO WHERE ${WHERE}`,
    [code],
  );
  if (rows.length !== 1) throw new Error(`Expected one price row for ${code} on ${branch}, found ${rows.length}`);
  return { p: Number(rows[0].p), cop: Number(rows[0].cop), usd: Number(rows[0].usd), name: String(rows[0].name) };
}

export async function readFactors(branch: BusinessBranch): Promise<Factors> {
  const [t] = await adnQuery(branch, "SELECT TASAVTACOP cop, TASAVTA usd FROM tasa WHERE TASAVTACOP > 0 AND TASAVTA > 0 ORDER BY DIA DESC LIMIT 1");
  return { cop: Number(t.cop), usd: Number(t.usd) };
}

/** Writes `to` over `from` with the branch's write window open just for this. */
async function write(branch: BusinessBranch, code: string, from: PriceValues, to: PriceValues, current: PriceValues) {
  await adnArmWrites(branch, 1);
  try {
    const one = { mode: "apply", maxRows: 1 } as const;
    if (!samePrices(from, to) && samePrices(current, from)) await adnWrite(branch, SET_PRICE, [to.cop, to.p, to.usd, code, from.cop, from.p, from.usd], one);
    if (current.name === from.name && from.name !== to.name) await adnWrite(branch, SET_NAME, [to.name, code, from.name], one);
  } finally {
    // If closing fails, the window still ends by itself in a minute.
    await adnArmWrites(branch, 0).catch((e) => console.error("Could not close the write window", branch, e));
  }
}

type Item = { branch: BusinessBranch; code: string; before: PriceValues; after: PriceValues };
/** What ADN really holds afterwards, read back: a lost answer must not hide a write. */
export type Outcome = { branch: BusinessBranch; price: boolean; name: boolean };

export class PriceError extends Error {}

/** One product's change (one price per store product): several at once for a received order. */
export type Target = { branch: BusinessBranch; code: string; from: number; price: number; /** A new name she typed, and the one she saw. */ name?: string; fromName?: string };

export const applyPrice = (uid: string, id: string, price: number, targets: Omit<Target, "price">[]) =>
  applyPrices(uid, id, targets.map((t) => ({ ...t, price })));

export async function applyPrices(uid: string, id: string, targets: Target[]) {
  const ref = adminDb!.collection(COLLECTION).doc(id);
  const done = (await ref.get()).data();
  if (done) return done.outcome as Outcome[]; // tapped twice

  // Everything is checked before anything is written.
  const items: Item[] = [];
  const factors = new Map<BusinessBranch, Factors>();
  for (const t of targets) {
    if (!factors.has(t.branch)) factors.set(t.branch, await readFactors(t.branch));
    const before = await readPrice(t.branch, t.code);
    if (!same(before.cop, t.from)) throw new PriceError("El precio cambió en ADN desde que preparé la tarjeta. Pídemelo otra vez.");
    if (t.name !== undefined && before.name !== t.fromName) throw new PriceError("El nombre cambió en ADN. Recarga e inténtalo otra vez.");
    // Only the name: the price columns stay as they are.
    const plan = t.name !== undefined && same(before.cop, t.price) ? { after: before } : planPrice(before, factors.get(t.branch)!, t.price);
    if ("problem" in plan) throw new PriceError(plan.problem);
    items.push({ branch: t.branch, code: t.code, before, after: { ...plan.after, name: t.name ?? plan.after.name } });
  }
  await ref.create({ uid, at: new Date().toISOString(), price: targets.length === 1 ? targets[0].price : null, items, outcome: [] });

  const outcome: Outcome[] = [];
  for (const { branch, code, before, after } of items) {
    await write(branch, code, before, after, before).catch((e) => console.error("Price change failed", branch, code, e));
    const now = await readPrice(branch, code).catch(() => null);
    outcome.push({ branch, price: !!now && samePrices(now, after), name: !!now && now.name === after.name });
  }
  // Nothing changed anywhere: forget it, so she can try again.
  const untouched = items.every(({ before, after }, i) => (samePrices(before, after) || !outcome[i].price) && (before.name === after.name || !outcome[i].name));
  if (untouched) {
    await ref.delete();
    throw new PriceError("No se pudo cambiar en ADN. Revisa que el servidor de la tienda esté encendido.");
  }
  await ref.update({ outcome });
  return outcome;
}

/** Puts the previous values back, only where ADN still holds what we wrote. */
export async function undoPrice(uid: string, id: string) {
  const ref = adminDb!.collection(COLLECTION).doc(id);
  const record = (await ref.get()).data() as { items: Item[] } | undefined;
  if (!record) throw new PriceError("No encuentro ese cambio.");
  const left: BusinessBranch[] = [];
  for (const { branch, code, before, after } of record.items) {
    const current = await readPrice(branch, code);
    await write(branch, code, after, before, current).catch((e) => console.error("Price undo failed", branch, code, e));
    const now = await readPrice(branch, code);
    if (!samePrices(now, before) || now.name !== before.name) left.push(branch);
  }
  await ref.update({ undone_at: new Date().toISOString(), undone_by: uid, not_undone: left });
  return left;
}
