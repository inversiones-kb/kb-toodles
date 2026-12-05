"use server";

import { adminDb } from "@/config/firebase-admin";
import { adnQuery } from "@/lib/adn";
import { DAY_SALES_SQL } from "@/lib/adn-queries";
import { BRANCH_CHECKOUT_COUNT, type BusinessBranch } from "@/types/businessBranch.types";
import { firstUnclaimedSale } from "@/utils/checkout.utils";

const TIME_ZONE = "America/Caracas";
const caracasDate = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(new Date());
const dayStart = (date: string) => new Date(`${date}T00:00:00-04:00`);
const valid = (branch: BusinessBranch, caja: number) =>
  Number.isInteger(caja) && caja >= 1 && caja <= (BRANCH_CHECKOUT_COUNT[branch] ?? 0);

const shiftsOf = (branch: BusinessBranch, caja: number) =>
  adminDb!
    .collection("register_balances")
    .where("branch", "==", branch)
    .where("checkout_number", "==", caja);

// A physical register holds one open shift at a time (a cashier may hold several
// registers). Returns who has it, or null. Only today's shifts count: one
// forgotten open days ago must not stop the store. Errors return null for the
// same reason.
export async function getCheckoutOccupant(
  branch: BusinessBranch,
  caja: number,
): Promise<string | null> {
  if (!valid(branch, caja)) return null;
  try {
    const open = await shiftsOf(branch, caja).where("status", "==", "OPEN").get();
    const today = dayStart(caracasDate());
    const shift = open.docs
      .map((d) => d.data())
      .find((d) => !d.is_deleted && d.open_at?.toDate() >= today);
    if (!shift) return null;
    return `${shift.user_snapshot?.name ?? ""} ${shift.user_snapshot?.last_name ?? ""}`.trim() || "otra cajera";
  } catch (e) {
    console.error("getCheckoutOccupant failed:", e);
    return null;
  }
}

// When the register already sold today outside any shift, the time of that first
// sale (ISO), so a late opening can still cover it. Only a hint: null on any error.
export async function getUnclaimedSalesStart(
  branch: BusinessBranch,
  caja: number,
): Promise<string | null> {
  if (!valid(branch, caja)) return null;
  try {
    const date = caracasDate();
    const time = new Intl.DateTimeFormat("en-GB", {
      timeZone: TIME_ZONE,
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const [shifts, rows] = await Promise.all([
      shiftsOf(branch, caja).where("open_at", ">=", dayStart(date)).get(),
      adnQuery(branch, DAY_SALES_SQL, [date]),
    ]);
    const closes = shifts.docs
      .map((d) => d.data())
      .filter((d) => !d.is_deleted && d.closed_at)
      .map((d) => time.format(d.closed_at.toDate()));
    const sales = rows.filter((r) => Number(r.caja) === caja).map((r) => String(r.hora).slice(0, 8));
    const first = firstUnclaimedSale(sales, closes);
    return first ? new Date(`${date}T${first}-04:00`).toISOString() : null;
  } catch (e) {
    console.error("getUnclaimedSalesStart failed:", e);
    return null;
  }
}
