import { adnArmWrites, adnQuery, adnWriteBatch } from "@/lib/adn";
import { readFactors } from "@/lib/price-change";
import { reserveCode, reservedCodes } from "@/lib/reserved-codes";
import type { BusinessBranch } from "@/types/businessBranch.types";
import { nextCode } from "@/utils/new-products";
import { setPriceCode } from "@/utils/product-names";

// Creates a product in ADN (owner decision 2026-12-29, docs/plan-crear-productos-adn.md): the seven rows ADN itself makes,
// copied from a product made by hand, in one transaction. No cost or stock: those, and being on the POS, come with its
// first reception note. ADN products are never deleted.

/** A product made by hand in ADN, one per store that has this on. */
const TEMPLATE: Record<BusinessBranch, string> = { "la-fria": "061027", colon: "060632" }; // a store is offered in the app only when it is in CREATES_IN_ADN
// Table and its column with the product code, in the order the foreign keys ask for.
const TABLES: [string, string][] = [["adn_productos", "PDT_CODIGO"], ["adn_undprod", "UPP_PDT_CODIGO"], ["adn_undagru", "UGR_PDT_CODIGO"], ["adn_undmulti", "mul_ugr_pdt_codigo"], ["adn_barras", "BAR_UGR_PDT_CODIGO"], ["adn_ubicaprod", "UBI_PDT_CODIGO"], ["adn_precios", "PRE_UGR_PDT_CODIGO"]];

export class ProductError extends Error {}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export async function statements(branch: BusinessBranch, code: string, name: string, price: number) {
  const template = TEMPLATE[branch];
  const factors = await readFactors(branch);
  const base = round2(price * factors.cop);
  // Columns that differ from the template: a value, or an SQL expression.
  const set: Record<string, string | number | { sql: string }> = {
    PDT_CODIGO: code, PDT_DESCRIPCION: name, PDT_FOTO: `${code}.jpg`, PDT_COSTOMER: 0, PDT_COSTOOTRAMONEDA: 0,
    PDT_FCREACION: { sql: "NOW()" }, PDT_FECHA: { sql: "CURDATE()" }, PDT_FECHAREF: { sql: "CURDATE()" }, PDT_HORA: { sql: "CURTIME()" }, PDT_ESTACION: "APP",
    UPP_PDT_CODIGO: code, UPP_COSMAY: 0, UPP_COSTOP: 0, UPP_COSTOU: 0, UPP_EXISTENCIA: 0,
    UGR_PDT_CODIGO: code, UGR_EXIS: 0, UGR_EX1: 0, mul_ugr_pdt_codigo: code,
    BAR_BARRA: code, BAR_UGR_PDT_CODIGO: code, UBI_PDT_CODIGO: code,
    PRE_UGR_PDT_CODIGO: code, PRE_PRECIOCOP: price, PRE_PRECIO: base, PRE_PRECIOUSD: round2(base / factors.usd), PRE_METCOS: "0",
  };
  const columns = await adnQuery(
    branch,
    `SELECT TABLE_NAME t, COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${TABLES.map(() => "?").join(",")}) AND EXTRA NOT LIKE '%auto_increment%' AND EXTRA NOT LIKE '%GENERATED%' ORDER BY TABLE_NAME, ORDINAL_POSITION`,
    TABLES.map(([t]) => t),
  );
  return TABLES.map(([table, key]) => {
    const cols = columns.filter((r) => String(r.t).toLowerCase() === table).map((r) => String(r.c));
    const params: (string | number)[] = [];
    const values = cols.map((c) => {
      const v = set[c];
      if (v === undefined) return `\`${c}\``;
      if (typeof v === "object") return v.sql;
      params.push(v);
      return "?";
    });
    return { sql: `INSERT INTO ${table} (${cols.map((c) => `\`${c}\``).join(",")}) SELECT ${values.join(",")} FROM ${table} WHERE ${key} = ?`, params: [...params, template], rows: 1 };
  });
}

/** `existed`: ADN already had a product with that exact name, and that one is returned (a repeated tap, a lost answer). */
export async function createProduct(branch: BusinessBranch, dept: string, typed: string, price: number, holder: string) {
  const { name } = setPriceCode(typed.trim().toUpperCase(), price);
  if (name.length > 80) throw new ProductError("El nombre es demasiado largo.");
  const [same] = await adnQuery(branch, "SELECT PDT_CODIGO c FROM adn_productos WHERE PDT_DESCRIPCION = ? LIMIT 1", [name]);
  if (same) return { code: String(same.c), name, existed: true };

  // Every code ADN ever had, inactive products included, and the ones held in the app.
  const used = (await adnQuery(branch, "SELECT PDT_CODIGO c FROM adn_productos WHERE PDT_CODIGO LIKE ?", [`${dept}%`])).map((r) => String(r.c));
  const code = nextCode(dept, used, await reservedCodes(branch, dept));
  if (!code) throw new ProductError("Ese departamento no tiene códigos libres.");
  if (!(await reserveCode(branch, code, name, holder))) throw new ProductError("Otro producto tomó ese código, intenta de nuevo.");

  const inserts = await statements(branch, code, name, price);
  await adnArmWrites(branch, 1);
  try {
    await adnWriteBatch(branch, inserts);
  } catch (e) {
    if (e instanceof Error && e.message.includes("(404)")) throw new ProductError("Falta actualizar el agente de la sucursal: no se creó nada.");
    throw e;
  } finally {
    await adnArmWrites(branch, 0).catch((e) => console.error("Could not close the write window", branch, e));
  }
  return { code, name, existed: false };
}
