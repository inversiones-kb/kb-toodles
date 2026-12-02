import { adminDb } from "@/config/firebase-admin";

// A checkout can have several shifts/cashiers in a day, and a shift's own
// open_at is just "when the cashier clicked open in this app" - not
// necessarily when the register actually started being used, so windows are
// chained by closed_at instead: each shift's window is [previous shift's
// closed_at (or business open, for the first shift that day), this shift's
// own closed_at]. Sequential shifts tile the whole day with no gaps.
const TIME_ZONE = "America/Caracas";
const BUSINESS_OPEN_TIME = "07:00:00";
// Venezuela is a fixed UTC-4 offset (no DST) - anchoring the day boundary
// with this explicit offset means it is always the Caracas calendar day,
// regardless of what timezone the server process itself runs in.
const LOCAL_OFFSET = "-04:00";

export interface ShiftWindow {
  id: string;
  start_time: string;
  end_time: string;
}

function toLocalTime(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value === "object" && value !== null && "toDate" in value) {
    return (value as { toDate: () => Date }).toDate();
  }
  return null;
}

export async function getShiftWindows(
  branch: string,
  checkoutNumber: number,
  date: string,
  includeChecked: boolean,
): Promise<ShiftWindow[]> {
  if (!adminDb) throw new Error("Firebase Admin failed to initialize");

  const dayStart = new Date(`${date}T00:00:00${LOCAL_OFFSET}`);
  const dayEnd = new Date(`${date}T23:59:59.999${LOCAL_OFFSET}`);
  const businessOpen = new Date(`${date}T${BUSINESS_OPEN_TIME}${LOCAL_OFFSET}`);
  const eligibleStatuses = includeChecked ? ["PENDING", "CHECKED"] : ["PENDING"];

  // No status filter here on purpose: computing correct windows needs every
  // sibling shift that day (including already-CHECKED ones), even though
  // only eligibleStatuses are actually returned below.
  const snapshot = await adminDb
    .collection("register_balances")
    .where("branch", "==", branch)
    .where("checkout_number", "==", checkoutNumber)
    .where("open_at", ">=", dayStart)
    .where("open_at", "<=", dayEnd)
    .get();

  const withClose = snapshot.docs
    .map((doc) => ({ doc, closedAt: toDate(doc.data().closed_at) }))
    .filter((d): d is { doc: (typeof snapshot.docs)[number]; closedAt: Date } => d.closedAt !== null)
    .sort((a, b) => a.closedAt.getTime() - b.closedAt.getTime());

  const shifts: ShiftWindow[] = [];
  let previousClose = businessOpen;
  for (const { doc, closedAt } of withClose) {
    if (eligibleStatuses.includes(doc.data().status)) {
      shifts.push({
        id: doc.id,
        start_time: toLocalTime(previousClose),
        end_time: toLocalTime(closedAt),
      });
    }
    previousClose = closedAt;
  }
  return shifts;
}
