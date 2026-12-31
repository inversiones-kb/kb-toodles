// Read-only inventory queries (run with adnQuery). Only real items: 6-digit
// codes, so promotions/combos (PR..., etc.) are left out.

// Price list "A" + unit "UND" gives exactly one price row per product (Colón
// also has a list "B" for a few codes). PRE_PRECIOCOP is the real POS price,
// saldoinv ADN's own stock balance (same as agent/main.go's /products).
export const CATALOG_SQL = `
SELECT p.PDT_CODIGO AS code, p.PDT_DESCRIPCION AS name,
  CAST(pr.PRE_PRECIOCOP AS DOUBLE) AS price, CAST(IFNULL(s.stock, 0) AS DOUBLE) AS stock
FROM ADN_PRODUCTOS p
INNER JOIN ADN_PRECIOS pr ON pr.PRE_UGR_PDT_CODIGO = p.PDT_CODIGO
  AND pr.PRE_PLT_LISTA = 'A' AND pr.PRE_UGR_UND_ID = 'UND'
LEFT JOIN (SELECT CODIGO, SUM(SALDOF) AS stock FROM saldoinv GROUP BY CODIGO) s ON s.CODIGO = p.PDT_CODIGO
WHERE p.PDT_ESTADO = '1' AND p.PDT_CODIGO REGEXP '^[0-9]{6}$'
ORDER BY p.PDT_CODIGO`;

// Stock entries from purchase documents, one row per product/date/supplier.
// ponytail: returns the whole history (~17k movements today) and the app keeps
// the latest; the agent caps at 50.000 rows, so add a date floor before that.
export const ENTRIES_SQL = `
SELECT m.MPR_UPP_PDT_CODIGO AS code, DATE_FORMAT(d.DPV_FECHA, '%Y-%m-%d') AS date,
  v.PVD_NOMBRE AS supplier, CAST(SUM(m.MPR_CANTIDAD) AS DOUBLE) AS qty
FROM ADN_MOVPRO m
INNER JOIN ADN_DOCPRO d ON d.DPV_NUMERO = m.MPR_DPV_NUMERO AND d.DPV_TDT_CODIGO = m.MPR_DPV_TDT_CODIGO
  AND d.DPV_SCS_CODIGO = m.MPR_DPV_SCS_CODIGO AND d.DPV_PVD_CODIGO = m.MPR_DPV_PVD_CODIGO
LEFT JOIN ADN_PROVEEDORES v ON v.PVD_CODIGO = d.DPV_PVD_CODIGO
WHERE m.MPR_ACTIVO = 1 AND m.MPR_CONTABLE > 0 AND d.DPV_ACTIVO = 1 AND d.DPV_TIPTRA = 'D'
GROUP BY code, date, supplier`;

// Sale lines and units per product in the last 6 months: makes a product "active" with no recent
// entry, and gives the sales-based minimum.
export const SALES_6M_SQL = `
SELECT MCL_UPP_PDT_CODIGO AS code, COUNT(*) AS n, CAST(SUM(MCL_CANTIDAD) AS DOUBLE) AS units
FROM ADN_MOVCLI
WHERE MCL_ACTIVO = 1 AND MCL_FECHAHORA >= DATE_SUB(NOW(), INTERVAL 6 MONTH)
GROUP BY MCL_UPP_PDT_CODIGO`;

// Units and sale lines per product and week (params: from date, to date, both 'YYYY-MM-DD', `to` excluded).
// Weeks are numbered from Monday 1970-01-05 (see src/utils/sales-history.ts).
export const WEEKLY_SALES_SQL = `
SELECT MCL_UPP_PDT_CODIGO AS code, DATEDIFF(DATE(MCL_FECHAHORA), '1970-01-05') DIV 7 AS wk,
  CAST(SUM(MCL_CANTIDAD) AS DOUBLE) AS units, COUNT(*) AS n
FROM ADN_MOVCLI
WHERE MCL_ACTIVO = 1 AND MCL_FECHAHORA >= ? AND MCL_FECHAHORA < ?
GROUP BY code, wk`;

// One product's performance, for its detail panel (params: code). Month by month for a year,
// totals over the usual 6 months plus the last sale ever, and its latest reception notes.
export const PRODUCT_MONTHLY_SQL = `
SELECT DATE_FORMAT(MCL_FECHAHORA, '%Y-%m') AS month, CAST(SUM(MCL_CANTIDAD) AS DOUBLE) AS units, COUNT(*) AS n
FROM ADN_MOVCLI
WHERE MCL_ACTIVO = 1 AND MCL_UPP_PDT_CODIGO = ? AND MCL_FECHAHORA >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 11 MONTH), '%Y-%m-01')
GROUP BY month ORDER BY month`;

export const PRODUCT_SUMMARY_SQL = `
SELECT CAST(IFNULL(SUM(IF(MCL_FECHAHORA >= DATE_SUB(NOW(), INTERVAL 6 MONTH), MCL_CANTIDAD, 0)), 0) AS DOUBLE) AS units6,
  CAST(IFNULL(SUM(IF(MCL_FECHAHORA >= DATE_SUB(NOW(), INTERVAL 6 MONTH), 1, 0)), 0) AS SIGNED) AS lines6,
  DATE_FORMAT(MAX(MCL_FECHAHORA), '%Y-%m-%d') AS last_sale
FROM ADN_MOVCLI WHERE MCL_ACTIVO = 1 AND MCL_UPP_PDT_CODIGO = ?`;

export const PRODUCT_ENTRIES_SQL = `
SELECT DATE_FORMAT(d.DPV_FECHA, '%Y-%m-%d') AS date, v.PVD_NOMBRE AS supplier, CAST(SUM(m.MPR_CANTIDAD) AS DOUBLE) AS qty
FROM ADN_MOVPRO m
INNER JOIN ADN_DOCPRO d ON d.DPV_NUMERO = m.MPR_DPV_NUMERO AND d.DPV_TDT_CODIGO = m.MPR_DPV_TDT_CODIGO
  AND d.DPV_SCS_CODIGO = m.MPR_DPV_SCS_CODIGO AND d.DPV_PVD_CODIGO = m.MPR_DPV_PVD_CODIGO
LEFT JOIN ADN_PROVEEDORES v ON v.PVD_CODIGO = d.DPV_PVD_CODIGO
WHERE m.MPR_UPP_PDT_CODIGO = ? AND m.MPR_ACTIVO = 1 AND m.MPR_CONTABLE > 0 AND d.DPV_ACTIVO = 1 AND d.DPV_TIPTRA = 'D'
GROUP BY date, supplier ORDER BY date DESC LIMIT 8`;

/**
 * Days each product spent with no stock in the last 6 months, rebuilt from ADN's movement ledger
 * (view mov_productos_fechadec: signed quantity per movement) walking back from today's stock.
 * Balance is constant between movement days, so each interval is counted whole. About 12 s for the
 * whole catalog; with a code (params: code, code) about 0.3 s. Days before the first movement of
 * the window are not counted (unknown).
 */
const outDaysCte = (byCode: boolean) => `
WITH mv AS (
  SELECT CODIGO c, FECHA d, SUM(CONTABLE * CANTIDAD * CXUND) net
  FROM mov_productos_fechadec WHERE FECHA >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH)${byCode ? " AND CODIGO = ?" : ""} GROUP BY CODIGO, FECHA
), cur AS (SELECT CODIGO c, SUM(SALDOF) s FROM saldoinv${byCode ? " WHERE CODIGO = ?" : ""} GROUP BY CODIGO),
tot AS (SELECT c, SUM(net) t FROM mv GROUP BY c),
bal AS (
  SELECT mv.c, mv.d, cur.s - tot.t + SUM(mv.net) OVER (PARTITION BY mv.c ORDER BY mv.d) b,
         IFNULL(LEAD(mv.d) OVER (PARTITION BY mv.c ORDER BY mv.d), CURDATE()) nd
  FROM mv JOIN tot ON tot.c = mv.c JOIN cur ON cur.c = mv.c
)`;
const outDaysSql = (byCode: boolean) =>
  `${outDaysCte(byCode)}
SELECT c AS code, CAST(SUM(IF(b <= 0, DATEDIFF(nd, d), 0)) AS SIGNED) AS out_days FROM bal GROUP BY c`;

// The same, by week (numbered like src/utils/sales-history.ts); an interval counts in the week it starts.
export const OUT_DAYS_WEEKLY_SQL = `${outDaysCte(false)}
SELECT c AS code, DATEDIFF(d, '1970-01-05') DIV 7 AS wk, CAST(SUM(IF(b <= 0, DATEDIFF(nd, d), 0)) AS SIGNED) AS out_days
FROM bal GROUP BY c, wk HAVING out_days > 0`;
export const OUT_DAYS_SQL = outDaysSql(false);
export const PRODUCT_OUT_DAYS_SQL = outDaysSql(true);

// What a product sold one year ago: in the 6 weeks starting today's date a year back (`f`) and in the
// 26 weeks before that (`b`). Their ratio, by group, says how the coming weeks compare with the recent
// ones (back to school, Christmas...).
export const SEASON_SQL = `
SELECT MCL_UPP_PDT_CODIGO AS code,
  CAST(SUM(IF(MCL_FECHAHORA >= DATE_SUB(CURDATE(), INTERVAL 1 YEAR), MCL_CANTIDAD, 0)) AS DOUBLE) AS f,
  CAST(SUM(IF(MCL_FECHAHORA < DATE_SUB(CURDATE(), INTERVAL 1 YEAR), MCL_CANTIDAD, 0)) AS DOUBLE) AS b
FROM ADN_MOVCLI
WHERE MCL_ACTIVO = 1
  AND MCL_FECHAHORA >= DATE_SUB(DATE_SUB(CURDATE(), INTERVAL 1 YEAR), INTERVAL 182 DAY)
  AND MCL_FECHAHORA < DATE_ADD(DATE_SUB(CURDATE(), INTERVAL 1 YEAR), INTERVAL 42 DAY)
GROUP BY MCL_UPP_PDT_CODIGO`;

// Reception notes of some products from a date on (params: the codes, then 'YYYY-MM-DD'), one row per
// product and day: what arrived after an order was sent.
export const receiptsSql = (count: number) => `
SELECT m.MPR_UPP_PDT_CODIGO AS code, DATE_FORMAT(d.DPV_FECHA, '%Y-%m-%d') AS date, CAST(SUM(m.MPR_CANTIDAD) AS DOUBLE) AS qty
FROM ADN_MOVPRO m
INNER JOIN ADN_DOCPRO d ON d.DPV_NUMERO = m.MPR_DPV_NUMERO AND d.DPV_TDT_CODIGO = m.MPR_DPV_TDT_CODIGO
  AND d.DPV_SCS_CODIGO = m.MPR_DPV_SCS_CODIGO AND d.DPV_PVD_CODIGO = m.MPR_DPV_PVD_CODIGO
WHERE m.MPR_UPP_PDT_CODIGO IN (${Array(count).fill("?").join(",")}) AND m.MPR_ACTIVO = 1 AND m.MPR_CONTABLE > 0
  AND d.DPV_ACTIVO = 1 AND d.DPV_TIPTRA = 'D' AND d.DPV_FECHA >= ?
GROUP BY code, date`;

// The reception notes that carry some of those products from a date on (params: the codes, then 'YYYY-MM-DD'), to tell
// them apart: DPV_DESCRIPCION is the comment typed on the note.
export const receptionNotesSql = (count: number) => `
SELECT d.DPV_NUMERO AS number, DATE_FORMAT(d.DPV_FECHA, '%Y-%m-%d') AS date, d.DPV_DESCRIPCION AS note,
  CAST(d.DPV_NETOUSD AS DOUBLE) AS usd, m.MPR_UPP_PDT_CODIGO AS code, CAST(SUM(m.MPR_CANTIDAD) AS DOUBLE) AS qty
FROM ADN_MOVPRO m
INNER JOIN ADN_DOCPRO d ON d.DPV_NUMERO = m.MPR_DPV_NUMERO AND d.DPV_TDT_CODIGO = m.MPR_DPV_TDT_CODIGO
  AND d.DPV_SCS_CODIGO = m.MPR_DPV_SCS_CODIGO AND d.DPV_PVD_CODIGO = m.MPR_DPV_PVD_CODIGO
WHERE m.MPR_UPP_PDT_CODIGO IN (${Array(count).fill("?").join(",")}) AND m.MPR_ACTIVO = 1 AND m.MPR_CONTABLE > 0
  AND d.DPV_ACTIVO = 1 AND d.DPV_TDT_CODIGO = 'NRC' AND d.DPV_FECHA >= ?
GROUP BY d.DPV_NUMERO, d.DPV_SCS_CODIGO, date, note, usd, code
ORDER BY date DESC LIMIT 500`;

// Units per product and month between two dates, both included (params: the codes, from, to).
export const salesRangeSql = (count: number) => `
SELECT MCL_UPP_PDT_CODIGO AS code, DATE_FORMAT(MCL_FECHAHORA, '%Y-%m') AS month, CAST(SUM(MCL_CANTIDAD) AS DOUBLE) AS units
FROM ADN_MOVCLI
WHERE MCL_UPP_PDT_CODIGO IN (${Array(count).fill("?").join(",")}) AND MCL_ACTIVO = 1
  AND MCL_FECHAHORA >= ? AND MCL_FECHAHORA < DATE_ADD(?, INTERVAL 1 DAY)
GROUP BY code, month`;
