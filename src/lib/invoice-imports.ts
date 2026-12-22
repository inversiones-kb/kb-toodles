import { getStorage } from "firebase-admin/storage";
import { getAdminApp } from "@/config/firebase-admin-app";

// Invoices read from photos (one-off, December 2026): Firestore `invoice_imports` (server only) and the photos under invoices/ in the default bucket
// (no lifecycle rule: it is not clips/). Browsers never read either directly: the API gives a one-hour link to each photo.
export const INVOICES_COLLECTION = "invoice_imports";
export const invoiceBucket = () => getStorage(getAdminApp()).bucket(process.env.FIREBASE_STORAGE_BUCKET || `${process.env.FIREBASE_PROJECT_ID}.firebasestorage.app`);
export const photoUrl = async (path: string) => (await invoiceBucket().file(path).getSignedUrl({ version: "v4", action: "read", expires: Date.now() + 3600e3 }))[0];
