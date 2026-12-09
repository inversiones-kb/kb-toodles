// Checks firestore.rules by running the app's own client code (the services the cashier and
// admin screens call) against LOCAL emulators. Never touches the real project: it only talks to 127.0.0.1.
//
// Run it before publishing any rules change:
//   1. In a folder with a firebase.json that points to ../firestore.rules (emulators on
//      8080 firestore, 9099 auth):  npx firebase-tools emulators:start --only firestore,auth --project kb-toodles
//   2. npx tsx scripts/rules-test.ts      (it resets the emulators' data first)
// Every line says what must be allowed or denied; the last one is the tally.
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";

import { initializeApp } from "firebase-admin/app";
import { getAuth as adminAuth } from "firebase-admin/auth";
import { getFirestore as adminFirestore } from "firebase-admin/firestore";
import { connectAuthEmulator, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { addDoc, collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, query, updateDoc, where } from "firebase/firestore";

const seedApp = initializeApp({ projectId: "kb-toodles" }, "seed");
const seed = adminFirestore(seedApp);
const seedAuth = adminAuth(seedApp);

let pass = 0;
let fail = 0;
const failures: string[] = [];
async function check(name: string, expect: "allow" | "deny", fn: () => Promise<boolean | void>) {
  const log = console.log;
  const err = console.error;
  console.log = () => {};
  console.error = () => {};
  let allowed: boolean;
  try {
    const r = await fn();
    allowed = r === undefined ? true : r;
  } catch {
    allowed = false;
  }
  console.log = log;
  console.error = err;
  const ok = (expect === "allow") === allowed;
  if (ok) pass++;
  else {
    fail++;
    failures.push(name);
  }
  console.log(`${ok ? "OK   " : "FALLA"} [${expect === "allow" ? "debe poder" : "debe negar"}] ${name}`);
}

async function main() {
  await fetch("http://127.0.0.1:8080/emulator/v1/projects/kb-toodles/databases/(default)/documents", { method: "DELETE" });
  await fetch("http://127.0.0.1:9099/emulator/v1/projects/kb-toodles/accounts", { method: "DELETE" });
  const { db, auth } = await import("../src/firebaseConfig");
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const reg = await import("../src/services/register-balance.service");
  const exp = await import("../src/services/expense.service");
  const mp = await import("../src/services/mobile-payment.service");
  const emp = await import("../src/services/employee.service");
  const usr = await import("../src/services/user.service");
  const prov = await import("../src/services/provider.service");
  const note = await import("../src/services/note.service");

  // ---- seed (Admin SDK ignores the rules)
  const people = [
    { uid: "adminA", email: "admin@test.local", role: "ADMIN", employee_id: null },
    { uid: "cashA", email: "a@test.local", role: "CASHIER", employee_id: "empA" },
    { uid: "cashB", email: "b@test.local", role: "CASHIER", employee_id: "empB" },
    { uid: "vendorV", email: "v@test.local", role: "VENDOR", employee_id: "empV" },
    { uid: "offC", email: "off@test.local", role: "CASHIER", employee_id: "empC" },
  ];
  for (const p of people) {
    await seedAuth.createUser({ uid: p.uid, email: p.email, password: "secret123" });
    await seed.collection("users").doc(p.uid).set({ uid: p.uid, name: p.uid, last_name: "X", email: p.email, role: p.role, employee_id: p.employee_id, branch: "la-fria", is_active: p.uid !== "offC", is_deleted: false });
    if (p.employee_id) await seed.collection("employees").doc(p.employee_id).set({ name: p.uid, branch: "la-fria", is_deleted: false });
  }
  await seed.collection("register_balances").doc("closedA").set({ user_id: "cashA", branch: "la-fria", checkout_number: 2, status: "PENDING", is_deleted: false, total_expenses: 0, created_at: new Date() });
  await seed.collection("register_balances").doc("shiftB").set({ user_id: "cashB", branch: "la-fria", checkout_number: 3, status: "OPEN", is_deleted: false, total_expenses: 0, created_at: new Date() });
  await seed.collection("expenses").doc("expClosedA").set({ shift_id: "closedA", user_id: "cashA", amount: 5, description: "x", is_deleted: false });
  await seed.collection("expenses").doc("expB").set({ shift_id: "shiftB", user_id: "cashB", amount: 5, description: "x", is_deleted: false });
  await seed.collection("providers").doc("p1").set({ name: "P", is_deleted: false });
  await seed.collection("notes").doc("n1").set({ title: "N", is_deleted: false });
  await seed.collection("purchase_orders").doc("o1").set({ status: "DRAFT" });

  const login = async (email: string) => {
    await signOut(auth);
    await signInWithEmailAndPassword(auth, email, "secret123");
  };
  const ownsToken = () => auth.currentUser?.uid;

  // ================= before signing in =================
  await signOut(auth);
  console.log("\n== Sin sesión");
  await check("leer la lista de usuarios (la pantalla de login ya no lo hace)", "deny", async () => (await getDocs(query(collection(db, "users"), where("is_active", "==", true), where("is_deleted", "==", false)))).size >= 0);
  await check("leer un turno", "deny", async () => (await getDoc(doc(db, "register_balances", "closedA"))).exists());
  await check("escribir un turno", "deny", async () => !!(await addDoc(collection(db, "register_balances"), { user_id: "cashA", status: "OPEN" })));

  // ================= cashier A =================
  console.log("\n== Cajero A: lo que hace la app");
  await login("a@test.local");
  await check("entrar: leer su usuario (login y AuthProvider)", "allow", async () => (await getDoc(doc(db, "users", "cashA"))).exists());
  await check("entrar: leer su empleado", "allow", async () => (await getDoc(doc(db, "employees", "empA"))).exists());
  let shift = "";
  await check("abrir turno (openRegisterBalance)", "allow", async () => {
    const r = await reg.openRegisterBalance({ checkout_number: 1, user_snapshot: { id: "cashA", name: "A", last_name: "X", role: "CASHIER" } as never, status: "OPEN", user_id: "cashA", total_expenses: 0, total_mobile_payments: 0, branch: "la-fria" } as never);
    shift = r.data as string;
    return r.success;
  });
  await check("listar sus turnos abiertos (query de la pantalla del cajero)", "allow", async () => (await getDocs(query(collection(db, "register_balances"), where("user_id", "==", "cashA"), where("status", "==", "OPEN")))).size === 1);
  await check("leer su turno por id (useDoc)", "allow", async () => (await getDoc(doc(db, "register_balances", shift))).exists());
  let e1 = "";
  await check("registrar un gasto (createExpense + suma en el turno)", "allow", async () => {
    const r = await exp.createExpense({ shift_id: shift, amount: 10, description: "cafe", user_id: "cashA" } as never);
    e1 = (r.data as { id: string }).id;
    return r.success && (await getDoc(doc(db, "register_balances", shift))).data()?.total_expenses === 10;
  });
  let m1 = "";
  await check("registrar un pago móvil (createMobilePayment)", "allow", async () => {
    const r = await mp.createMobilePayment({ shift_id: shift, amount: 20, user_id: "cashA" } as never);
    m1 = (r.data as { id: string }).id;
    return r.success;
  });
  await check("listar gastos de su turno (query con shift_id e is_deleted)", "allow", async () => (await getDocs(query(collection(db, "expenses"), where("shift_id", "==", shift), where("is_deleted", "==", false)))).size === 1);
  await check("listar pagos móviles de su turno", "allow", async () => (await getDocs(query(collection(db, "mobile_payments"), where("shift_id", "==", shift), where("is_deleted", "==", false)))).size === 1);
  await check("editar su gasto (updateExpense, transacción)", "allow", async () => (await exp.updateExpense(e1, { amount: 12, description: "cafe 2" })).success);
  await check("editar su pago móvil", "allow", async () => (await mp.updateMobilePayment(m1, { amount: 25, ref: "1234" })).success);
  await check("borrar (soft) su pago móvil", "allow", async () => (await mp.softDeleteMobilePayment(m1)).success);
  await check("borrar (soft) su gasto", "allow", async () => (await exp.softDeleteExpense(e1)).success);
  await check("cerrar turno (updateRegisterBalance con dinero y PENDING)", "allow", async () => (await reg.updateRegisterBalance(shift, { closed_at: new Date(), money: { cop: { cash: 1 } } as never, z_report_number: 1, is_fiscal: true, status: "PENDING" })).success);

  console.log("\n== Cajero A: lo que NO debe poder");
  await check("agregar un gasto a un turno ya cerrado", "deny", async () => (await exp.createExpense({ shift_id: shift, amount: 1, description: "tarde", user_id: "cashA" } as never)).success);
  await check("editar un gasto de un turno cerrado", "deny", async () => (await exp.updateExpense("expClosedA", { amount: 99, description: "x" })).success);
  await check("modificar su turno ya cerrado", "deny", async () => (await reg.updateRegisterBalance(shift, { z_report_number: 9 })).success);
  await check("reabrir su turno (status OPEN)", "deny", async () => (await reg.updateRegisterBalance("closedA", { status: "OPEN" })).success);
  await check("leer el turno de otro cajero", "deny", async () => (await getDoc(doc(db, "register_balances", "shiftB"))).exists());
  await check("listar turnos sin filtrar por él", "deny", async () => (await getDocs(collection(db, "register_balances"))).size >= 0);
  await check("leer un gasto de otro cajero", "deny", async () => (await getDoc(doc(db, "expenses", "expB"))).exists());
  await check("sumar un gasto al turno de otro", "deny", async () => (await exp.createExpense({ shift_id: "shiftB", amount: 1, description: "x", user_id: "cashA" } as never)).success);
  await check("abrir un turno a nombre de otro", "deny", async () => !!(await addDoc(collection(db, "register_balances"), { user_id: "cashB", status: "OPEN", branch: "la-fria" })));
  await check("abrir un turno ya en estado CHECKED", "deny", async () => !!(await addDoc(collection(db, "register_balances"), { user_id: "cashA", status: "CHECKED", branch: "la-fria" })));
  const second = await reg.openRegisterBalance({ checkout_number: 4, user_snapshot: { id: "cashA" } as never, status: "OPEN", user_id: "cashA", total_expenses: 0, total_mobile_payments: 0, branch: "la-fria" } as never);
  await check("marcar su turno como CHECKED", "deny", async () => (await reg.updateRegisterBalance(second.data as string, { status: "CHECKED" })).success);
  await check("pasar su turno a otro cajero", "deny", async () => (await reg.updateRegisterBalance(second.data as string, { user_id: "cashB" } as never)).success);
  await check("borrar un turno para siempre", "deny", async () => { await deleteDoc(doc(db, "register_balances", second.data as string)); return true; });
  await check("hacerse ADMIN (editar su usuario)", "deny", async () => { await updateDoc(doc(db, "users", "cashA"), { role: "ADMIN" }); return true; });
  await check("leer el usuario de otro", "deny", async () => (await getDoc(doc(db, "users", "cashB"))).exists());
  await check("listar usuarios", "deny", async () => (await getDocs(collection(db, "users"))).size >= 0);
  await check("leer el empleado de otro", "deny", async () => (await getDoc(doc(db, "employees", "empB"))).exists());
  await check("leer proveedores", "deny", async () => (await getDocs(collection(db, "providers"))).size >= 0);
  await check("leer notas", "deny", async () => (await getDocs(collection(db, "notes"))).size >= 0);
  await check("leer pedidos de compra (solo servidor)", "deny", async () => (await getDoc(doc(db, "purchase_orders", "o1"))).exists());

  // ================= cashier B / vendor / inactive =================
  console.log("\n== Otros cajeros");
  await login("b@test.local");
  await check("cajero B lee su propio turno", "allow", async () => (await getDoc(doc(db, "register_balances", "shiftB"))).exists());
  await check("cajero B no lee el turno de A", "deny", async () => (await getDoc(doc(db, "register_balances", "closedA"))).exists());
  await login("v@test.local");
  await check("vendedor: leer su usuario", "allow", async () => (await getDoc(doc(db, "users", "vendorV"))).exists());
  await check("vendedor: abrir un turno", "deny", async () => !!(await addDoc(collection(db, "register_balances"), { user_id: "vendorV", status: "OPEN" })));
  await login("off@test.local");
  await check("usuario desactivado: abrir un turno", "deny", async () => !!(await addDoc(collection(db, "register_balances"), { user_id: "offC", status: "OPEN" })));

  // ================= admin =================
  console.log("\n== Admin: lo que hace la app");
  await login("admin@test.local");
  await check("listar turnos con filtros (cuadre de cajas)", "allow", async () => (await getDocs(query(collection(db, "register_balances"), where("is_deleted", "==", false), where("branch", "==", "la-fria")))).size >= 3);
  await check("listar usuarios de la sucursal", "allow", async () => (await getDocs(query(collection(db, "users"), where("is_deleted", "==", false), where("branch", "==", "la-fria")))).size >= 3);
  await check("listar empleados", "allow", async () => (await getDocs(query(collection(db, "employees"), where("is_deleted", "==", false), where("branch", "==", "la-fria")))).size >= 3);
  await check("listar proveedores y notas", "allow", async () => (await getDocs(collection(db, "providers"))).size + (await getDocs(collection(db, "notes"))).size === 2);
  await check("revisión: leer gastos de un turno ajeno", "allow", async () => (await getDocs(query(collection(db, "expenses"), where("shift_id", "==", "closedA"), where("is_deleted", "==", false)))).size === 1);
  await check("corregir un turno cerrado (updateRegisterBalance)", "allow", async () => (await reg.updateRegisterBalance("closedA", { status: "CHECKED", z_report_number: 5 })).success);
  await check("corregir un gasto de un turno cerrado (adminUpdateExpense)", "allow", async () => (await exp.adminUpdateExpense("expClosedA", { amount: 7, description: "y" })).success);
  await check("borrar gasto de un turno cerrado (adminDeleteExpense)", "allow", async () => (await exp.adminDeleteExpense("expClosedA")).success);
  await check("crear turno a mano (createRegisterBalance)", "allow", async () => (await reg.createRegisterBalance({ user_id: "cashA", status: "CHECKED", branch: "la-fria", user_snapshot: { id: "cashA" } } as never)).success);
  await check("borrar un turno (soft y definitivo)", "allow", async () => (await reg.softDeleteRegisterBalance("shiftB")).success && (await reg.hardDeleteRegisterBalance("shiftB")).success);
  await check("crear y editar empleado", "allow", async () => (await emp.createEmployee({ name: "E", branch: "la-fria" } as never)).success && (await emp.updateEmployee("empA", { name: "E2" } as never)).success);
  await check("editar usuario (cambiar rol, activar)", "allow", async () => (await usr.updateUser("cashA", { is_active: true } as never)).success);
  await check("crear y borrar proveedor", "allow", async () => (await prov.createProvider({ name: "Z" } as never)).success && (await prov.hardDeleteProvider("p1")).success);
  await check("crear y borrar nota", "allow", async () => (await note.createNote({ title: "T" } as never)).success && (await note.hardDeleteNote("n1")).success);
  await check("leer pedidos de compra directo (solo servidor)", "deny", async () => (await getDoc(doc(db, "purchase_orders", "o1"))).exists());
  void ownsToken;

  console.log(`\nResultado: ${pass} bien, ${fail} mal`);
  if (failures.length) console.log("Fallaron:\n - " + failures.join("\n - "));
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
