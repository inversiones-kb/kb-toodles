import { adminDb } from "@/config/firebase-admin";

// A checkout can have several shifts/cashiers in a day. ADN knows nothing about
// our employees, so each shift is matched to ADN movements purely by time: its
// own window is [open_at, closed_at] on that checkout. Sales made while no
// shift is open belong to nobody.
const TIME_ZONE = "America/Caracas";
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
  const eligibleStatuses = includeChecked ? ["PENDING", "CHECKED"] : ["PENDING"];

  const snapshot = await adminDb
    .collection("register_balances")
    .where("branch", "==", branch)
    .where("checkout_number", "==", checkoutNumber)
    .where("open_at", ">=", dayStart)
    .where("open_at", "<=", dayEnd)
    .get();

  return snapshot.docs
    .flatMap((doc) => {
      const openAt = toDate(doc.data().open_at);
      const closedAt = toDate(doc.data().closed_at);
      if (doc.data().is_deleted) return [];
      if (!openAt || !closedAt || !eligibleStatuses.includes(doc.data().status)) return [];
      return [{ id: doc.id, start_time: toLocalTime(openAt), end_time: toLocalTime(closedAt) }];
    })
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
}
