"use server";

import { adminDb } from "@/config/firebase-admin";
import { adnQuery } from "@/lib/adn";
import { isUserToken } from "@/lib/require-admin";
import { DAY_SALES_SQL } from "@/lib/adn-queries";
import { BRANCH_CHECKOUT_COUNT, type BusinessBranch } from "@/types/businessBranch.types";
import { caracasDay, closingTime, firstUnclaimedSale } from "@/utils/checkout.utils";

const TIME_ZONE = "America/Caracas";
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
  idToken: string | undefined,
): Promise<string | null> {
  // Server actions are public endpoints: only signed-in users may read the registers' state.
  if (!valid(branch, caja) || !(await isUserToken(idToken))) return null;
  try {
    const open = await shiftsOf(branch, caja).where("status", "==", "OPEN").get();
    const today = dayStart(caracasDay(new Date()));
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
  idToken: string | undefined,
): Promise<string | null> {
  if (!valid(branch, caja) || !(await isUserToken(idToken))) return null;
  try {
    const date = caracasDay(new Date());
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

// Closing time to store for a shift (ISO). Differs from "now" only when the
// shift is being closed on a later day. Null if it cannot be worked out.
export async function getClosingTime(shiftId: string, idToken: string | undefined): Promise<string | null> {
  if (!(await isUserToken(idToken))) return null;
  try {
    const shift = (await adminDb!.collection("register_balances").doc(shiftId).get()).data();
    const openAt: Date | undefined = shift?.open_at?.toDate();
    if (!shift || !openAt) return null;
    const others = await shiftsOf(shift.branch, shift.checkout_number)
      .where("open_at", ">", openAt)
      .where("open_at", "<=", new Date(`${caracasDay(openAt)}T23:59:59-04:00`))
      .get();
    const openings = others.docs
      .map((d) => d.data())
      .filter((d) => !d.is_deleted)
      .map((d) => d.open_at.toDate() as Date);
    return closingTime(openAt, new Date(), openings).toISOString();
  } catch (e) {
    console.error("getClosingTime failed:", e);
    return null;
  }
}
