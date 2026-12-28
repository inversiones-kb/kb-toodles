import type { BusinessBranch } from "../types/businessBranch.types";

export interface InventoryProduct {
  code: string;
  name: string;
  price: number;
  stock: number;
  /** Latest purchase entry (YYYY-MM-DD) and its quantity. */
  entry_date: string | null;
  entry_qty: number | null;
  /** Latest entry that names a supplier (most are "INDEFINIDO" in ADN). */
  supplier: string | null;
  supplier_date: string | null;
  /** What else it is called (by suppliers or by her); the search finds it by these too. */
  aliases?: string[];
}

type Row = Record<string, string | number | null>;

export function buildInventory(catalog: Row[], entries: Row[]): InventoryProduct[] {
  const products = new Map<string, InventoryProduct>(
    catalog.map((r) => [
      String(r.code),
      {
        code: String(r.code),
        name: String(r.name).trim(),
        price: Number(r.price),
        stock: Number(r.stock),
        entry_date: null,
        entry_qty: null,
        supplier: null,
        supplier_date: null,
      },
    ]),
  );
  for (const e of entries) {
    const p = products.get(String(e.code));
    if (!p) continue;
    const date = String(e.date);
    if (!p.entry_date || date > p.entry_date) {
      p.entry_date = date;
      p.entry_qty = Number(e.qty);
    } else if (date === p.entry_date) {
      p.entry_qty! += Number(e.qty);
    }
    const supplier = String(e.supplier ?? "").trim();
    if (supplier && supplier.toUpperCase() !== "INDEFINIDO" && (!p.supplier_date || date > p.supplier_date)) {
      p.supplier = supplier;
      p.supplier_date = date;
    }
  }
  return [...products.values()];
}

// Category = first two digits of the code. The names come from La Fría's ADN_DEPARTAMENTOS.
const LA_FRIA_CATEGORIES: Record<string, string> = {
    "01": "Papelería", "02": "Hogar", "03": "Juguetería", "04": "Ferretería",
    "05": "Cosas personales", "06": "Bisutería", "07": "Artículos de cabello", "08": "Uñas",
    "09": "Ropa", "10": "Navidad", "11": "Maquillaje", "12": "Plástico desechable",
    "13": "Bolsos", "14": "Correas", "15": "Gorras", "16": "Lentes",
    "17": "Detalles y regalos", "18": "Medicamentos", "19": "Mercería", "20": "Producto KB",
    "21": "Tienda D1", "22": "Artículo mango bajito", "23": "Artículos de belleza", "24": "Relojería",
    "25": "Prendas de acero", "26": "Tecnología", "27": "Librería", "29": "Mayor KB",
};

// Colón uses the same categories: its products were created in La Fría first.
const CATEGORY_NAMES: Record<BusinessBranch, Record<string, string>> = { "la-fria": LA_FRIA_CATEGORIES, colon: LA_FRIA_CATEGORIES };

export const categoryLabel = (branch: BusinessBranch, id: string) =>
  `${id} · ${CATEGORY_NAMES[branch][id] ?? "Sin nombre"}`;

/** Block title for orders: the category's name, or "Categoría NN" while it has none. */
export const categoryName = (branch: BusinessBranch, id: string) => CATEGORY_NAMES[branch][id] ?? `Categoría ${id}`;

const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Every word of `search` must appear in the code or name, ignoring accents. */
// Each product's searchable text is built once, not on every keystroke (11k products).
const searchText = new WeakMap<InventoryProduct, string>();
const textOf = (p: InventoryProduct) => {
  let t = searchText.get(p);
  if (t === undefined) searchText.set(p, (t = normalize(`${p.code} ${p.name} ${p.aliases?.join(" ") ?? ""}`)));
  return t;
};

export function filterInventory(
  products: InventoryProduct[],
  { search, category, maxStock }: { search: string; category: string; maxStock: number | null },
): InventoryProduct[] {
  const words = normalize(search).split(/\s+/).filter(Boolean);
  return products.filter((p) => {
    if (category && !p.code.startsWith(category)) return false;
    if (maxStock !== null && p.stock > maxStock) return false;
    if (!words.length) return true;
    const text = textOf(p);
    return words.every((w) => text.includes(w));
  });
}

/** One row per real product: what each store has of it (`twinFor` gives the other store's one). */
export type StoreRow = { here: InventoryProduct | null; there: InventoryProduct | null };

export function mergeStores(own: InventoryProduct[], other: InventoryProduct[], twinFor: (p: InventoryProduct) => InventoryProduct | null): StoreRow[] {
  const used = new Set<string>();
  const rows: StoreRow[] = own.map((here) => {
    const there = twinFor(here);
    if (there) used.add(there.code);
    return { here, there };
  });
  for (const there of other) if (!used.has(there.code)) rows.push({ here: null, there });
  return rows;
}
