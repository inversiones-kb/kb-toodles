"use server";

import { adminDb } from "@/config/firebase-admin";
import { adnQuery } from "@/lib/adn";
import { isUserToken } from "@/lib/require-admin";
import { DAY_SALES_SQL } from "@/lib/adn-queries";
import { buildCashSummary } from "@/services/cash-summary.service";
import { BRANCH_CHECKOUT_COUNT, type BusinessBranch } from "@/types/businessBranch.types";
import { caracasDay, closeReminderDue, closeWarnings, closingTime, firstUnclaimedSale } from "@/utils/checkout.utils";

const TIME_ZONE = "America/Caracas";
const localTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hour12: false,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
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
// sale (ISO), so a late opening can still cover it. `ok: false` when ADN could not be checked: the
// shift then opens anyway (never block the store) but is flagged for the administrator.
export async function getUnclaimedSalesStart(
  branch: BusinessBranch,
  caja: number,
  idToken: string | undefined,
): Promise<{ from: string | null; ok: boolean }> {
  if (!valid(branch, caja) || !(await isUserToken(idToken))) return { from: null, ok: false };
  try {
    const date = caracasDay(new Date());
    const [shifts, rows] = await Promise.all([
      shiftsOf(branch, caja).where("open_at", ">=", dayStart(date)).get(),
      adnQuery(branch, DAY_SALES_SQL, [date]),
    ]);
    const closes = shifts.docs
      .map((d) => d.data())
      .filter((d) => !d.is_deleted && d.closed_at)
      .map((d) => localTime.format(d.closed_at.toDate()));
    const sales = rows.filter((r) => Number(r.caja) === caja).map((r) => String(r.hora).slice(0, 8));
    const first = firstUnclaimedSale(sales, closes);
    return { from: first ? new Date(`${date}T${first}-04:00`).toISOString() : null, ok: true };
  } catch (e) {
    console.error("getUnclaimedSalesStart failed:", e);
    return { from: null, ok: false };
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

// Compares what the cashier is about to close with ADN (punto, pago móvil and
// whether the register sold at all). Returns only warning texts; null when it
// could not check, which must never stop a close.
export async function getCloseWarnings(
  shiftId: string,
  own: { pos: number; mobile: number },
  idToken: string | undefined,
): Promise<string[] | null> {
  if (!(await isUserToken(idToken))) return null;
  try {
    const check = async () => {
      const shift = (await adminDb!.collection("register_balances").doc(shiftId).get()).data();
      const openAt: Date | undefined = shift?.open_at?.toDate();
      const close = await getClosingTime(shiftId, idToken);
      if (!shift || !openAt || !close || shift.status !== "OPEN") return null;
      const day = caracasDay(openAt);
      const caja = String(shift.checkout_number).padStart(2, "0");
      // Punto is the day's: ADN from the start of the day to this close against the lotes of this
      // shift plus the register's earlier shifts. Pago móvil and the sales check stay per shift.
      const [{ money, rowCount }, { money: dayMoney }, earlier] = await Promise.all([
        buildCashSummary(shift.branch, day, caja, localTime.format(openAt), localTime.format(new Date(close))),
        buildCashSummary(shift.branch, day, caja, "00:00:00", localTime.format(new Date(close))),
        shiftsOf(shift.branch, shift.checkout_number)
          .where("open_at", ">=", dayStart(day))
          .where("open_at", "<", openAt)
          .get(),
      ]);
      const earlierPos = earlier.docs
        .map((d) => d.data())
        .filter((d) => !d.is_deleted)
        .reduce((t, d) => t + Number(d.money?.bs?.pos ?? 0), 0);
      // No lote yet and not the end of the day: most likely a morning shift, the last one registers it.
      const skipPunto = own.pos === 0 && !closeReminderDue(shift.branch, new Date());
      return closeWarnings(
        { rowCount, pos: dayMoney.bs.pos_system, mobile: money.bs.mobile_system },
        { pos: own.pos + earlierPos, mobile: own.mobile },
        skipPunto,
      );
    };
    // The cashier is waiting: a slow or unreachable server is "could not check".
    return await Promise.race([check(), new Promise<null>((done) => setTimeout(done, 10_000, null))]);
  } catch (e) {
    console.error("getCloseWarnings failed:", e);
    return null;
  }
}
