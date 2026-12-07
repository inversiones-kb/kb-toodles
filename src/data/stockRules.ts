import type { BusinessBranch } from "@/types/businessBranch.types";
import type { StockRule } from "@/utils/stock-minimums";

// Minimums defined by the administrator (2026-12-06). Prices are COP ("10COP" = 10.000).
// Papelería (01) and Ropa (09) fall back to 12 for products outside a group until per-product
// minimums are learned from sales (owner decision 2026-12-06). Departments 18, 20,
// 22, 27 and 29 are still undefined. Colón is left out for now.
const dept = (department: string, min: number, label: string): StockRule => ({ label, department, min });
const group = (department: string, label: string, words: string[], min: number, price?: { gte?: number; lt?: number }): StockRule => ({
  label, department, words, min, price_gte: price?.gte, price_lt: price?.lt,
});

const LA_FRIA: StockRule[] = [
  // 01 Papelería (earlier in the list wins a tie between groups)
  group("01", "Pointer", ["POINTER"], 24),
  group("01", "Marcadores", ["MARC", "MARCADOR"], 50),
  group("01", "Foami", ["FOAMI"], 20),
  group("01", "Lapiceros", ["LAPICERO"], 100),
  group("01", "Papel bond", ["PAPEL BOND"], 200),
  group("01", "Resmas de hojas", ["RESMA"], 30),
  group("01", "Papel", ["PAPEL"], 20),
  group("01", "Cartulina", ["CARTULINA"], 20),
  group("01", "Lápiz", ["LAPIZ"], 100),
  group("01", "Vinilo", ["VINILO"], 12),
  group("01", "Carpeta", ["CARPETA"], 12),
  group("01", "Tijera", ["TIJERA"], 12),
  group("01", "Borrador", ["BORRADOR"], 100),
  dept("01", 12, "Papelería (resto)"),
  // 09 Ropa
  group("09", "Media", ["MEDIA"], 50),
  group("09", "Conjuntos", ["CONJ", "CONJUNTO"], 12),
  group("09", "Boxer", ["BOXER"], 50, { lt: 10000 }),
  group("09", "Boxer de 10COP en adelante", ["BOXER"], 12, { gte: 10000 }),
  group("09", "Licra", ["LICRA"], 12),
  group("09", "Blusa barata", ["BLUSA"], 24, { lt: 30000 }),
  group("09", "Blusa de 30COP en adelante", ["BLUSA"], 12, { gte: 30000 }),
  group("09", "Franela", ["FRANELA"], 12),
  group("09", "Cachetero", ["CACHETERO"], 30),
  group("09", "Pijama", ["PIJAMA"], 12),
  group("09", "Franelilla", ["FRANELILLA"], 12),
  dept("09", 12, "Ropa (resto)"),
  // Departments with one general number
  dept("02", 12, "Hogar"), dept("03", 12, "Juguetería"), dept("04", 12, "Ferretería"),
  dept("05", 12, "Cosas personales"), dept("06", 24, "Bisutería"), dept("07", 12, "Artículos de cabello"),
  dept("08", 12, "Uñas"), dept("10", 12, "Navidad"), dept("11", 12, "Maquillaje"),
  dept("12", 12, "Plástico desechable"), dept("13", 12, "Bolsos"), dept("14", 12, "Correas"),
  dept("15", 12, "Gorras"), dept("16", 12, "Lentes"), dept("17", 12, "Detalles y regalos"),
  dept("19", 12, "Mercería"), dept("21", 12, "Tienda D1"), dept("23", 12, "Artículos de belleza"),
  dept("24", 12, "Relojería"), dept("25", 6, "Prendas de acero"), dept("26", 6, "Tecnología"),
];

// Colón has no group rules yet: its minimums come only from each product's sales ("Por ventas").
export const STOCK_RULES: Partial<Record<BusinessBranch, StockRule[]>> = { "la-fria": LA_FRIA, colon: [] };
