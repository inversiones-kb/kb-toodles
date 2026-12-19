import { adminDb } from "@/config/firebase-admin";
import type { CountItem, CountQty, CountUnits } from "@/utils/count-list";

// Server only (the Firestore rules close it to browsers): the public page goes through /api/count-lists.

export const COUNT_LISTS = "count_lists";
export const COUNT_LIST_DAYS = 7;

export interface CountList {
  title: string;
  unit: string;
  items: CountItem[];
  qty: CountQty;
  units?: CountUnits;
  pieces?: Record<string, number>;
  created_at: string;
  created_by: string;
  expires_at: string;
  submitted_at: string | null;
  order_id: string | null;
  is_deleted: boolean;
}

export const countListRef = (token: string) => adminDb!.collection(COUNT_LISTS).doc(token);

/** The link still takes quantities (even after she confirmed, to fix a slip): no order made yet, not expired. */
export const isCountListOpen = (l: CountList) => !l.order_id && l.expires_at > new Date().toISOString();
