# ADN Cash Reconciliation Sync

Automate cash (checkout) reconciliation between the ADN management software (local, no API) and our
first-party Next.js management tool, plus live read-only product/stock lookups and any future ADN data
(stats, payroll inputs, AI tools) from the same ADN database. One Go program, `adn-agent`, runs on each
branch's master machine (the always-on one); it only answers requests, the Next.js app decides what to ask.

## Hard rules
- **ADN's database is READ-ONLY, with one owner-approved exception (2026-12-06):** the agent's `POST /write` runs ONE signed `UPDATE` or `INSERT` per call (`agent/write.go`), and only while a signed `POST /write/arm` window (max 60 min, memory only) is open. Never DELETE/DDL/stacked statements/temp tables/stored procedures (those need a new binary on purpose). Every write carries a row cap (rolled back if exceeded), `mode: "preview"` runs and rolls back first (data rolls back, but ADN's `AUDITOR.*` audit tables are MyISAM, so a preview still leaves a phantom `MODIF` audit row per product: use previews sparingly), and applied statements are logged to `write.log` beside `config.json`. Drive it only through scripts that plan, preview and back up first (`scripts/adn-names.ts`, and `scripts/adn-prices.ts` for one-product price changes: ADN prices are 3 columns written together, PRE_PRECIOCOP / PRE_PRECIO = COP x tasa.TASAVTACOP / PRE_PRECIOUSD = PRE_PRECIO / tasa.TASAVTA; beyond that script, the only approved price writer is the assistant's confirmed change, owner decision 2026-12-11); close the window (`arm ... 0`) when done. Multi-table documents (purchases into ADN) must first be studied on a DB copy: ADN's own logic spans several tables. `/query` stays plain `SELECT` (CTEs allowed).
- Owner decision (2026-12-04): no dedicated SELECT-only DB user; the branches use ADN's existing users, so the agent's own barriers (HMAC signature + single SELECT/WITH on `/query`; armed window + UPDATE/INSERT-only + row cap on `/write`) are what protect the database. Never weaken them.
- Avoid dirty reads (`NOLOCK` / READ UNCOMMITTED): cash data must be exact. Keep queries short, indexed.
- Never commit credentials or secrets. Use `.env.local` (app) / `config.json` (agents, gitignored).
- Keep code light and fast; minimal dependencies.
- ADN's engine is MariaDB/MySQL (`?` placeholders, backtick-safe identifiers, `IFNULL`/`CAST(... AS DOUBLE)` style functions).
- Never run Claude Code on a master machine; develop/test locally against a DB copy or sample rows.


## Repo layout (Next.js repo `kb-toodles`, App Router, `src/`, npm)
```
kb-toodles/
├── CLAUDE.md
├── agent/                              # Go, independent of npm/TS/ESLint — the single `adn-agent` binary
│   ├── go.mod, main.go                 # /health, /products, config loading, DB connection
│   ├── query.go, query_test.go         # POST /query: HMAC-verified, SELECT/WITH-only SQL from the app
│   ├── config.example.json             # committed, no secrets
│   └── deploy/                         # gitignored — exactly what gets copied to a master machine
│       ├── config.json                 # real creds for that branch (dsn, api_key, signing_secret)
│       └── bin/adn-agent.exe
├── src/lib/adn.ts                      # adnQuery(): signs SQL, POSTs it to the branch's agent
├── src/lib/adn-queries.ts              # the SQL itself (ResumenT1/T2 so far) — changing a query = app deploy
├── src/services/cash-summary.service.ts   # reduces ResumenT1/T2 rows into the money._system fields
├── src/services/shift-windows.service.ts  # per-shift [open_at, closed_at] windows
├── src/services/ingest.service.ts         # applyIngest(): the only writer of money._system + status CHECKED
├── src/app/api/ingest/pull/route.ts       # POST — scheduler asks the app to pull a branch/day from the agent
├── src/app/api/ingest/route.ts, shifts/   # legacy push endpoints (the old master-machine agent); removable once pull is the only path
├── src/app/api/reports/daily-conciliation/route.ts  # GET — n8n's Telegram bot (/cuadre) reads this
├── src/app/[branch]/cajero/                         # cashier UI (open/close shift, expenses, mobile payments)
├── src/app/[branch]/dashboard/cuadre-de-cajas/       # admin reconciliation dashboard
└── n8n-workflows/kb-toodles/bot-router.json          # Telegram bot ("Toodles"): /cuadre + /consulta
```
- Build for a master machine (Windows) from macOS:
  `cd agent && GOOS=windows GOARCH=amd64 go build -o deploy/bin/adn-agent.exe .`
  then copy the whole `agent/deploy/` folder to the machine (e.g. `C:\adn-agent\`) and edit the `dsn` in its `config.json`.
- `.gitignore` covers `agent/deploy/`.
- Deployed layout on the master machine mirrors `deploy/`: `config.json` sits one level above `bin/adn-agent.exe` — the agent resolves its config path relative to `os.Executable()`'s own directory, never the process's working directory (Task Scheduler's cwd is unreliable).
- DSN convention: MySQL driver needs `?parseTime=true&loc=Local&interpolateParams=true` — `interpolateParams=true` specifically avoids `ER_NEED_REPREPARE` (1615) from server-side prepared statements against ADN's live, schema-shifting DB. `config.example.json` defaults to this. The DSN host is `127.0.0.1` (the agent runs on the ADN server itself).

## `agent/` — adn-agent (the only thing installed on a branch)

An always-on HTTP server on the master machine, reachable only via **Tailscale Funnel** (binds
`127.0.0.1` only — never a public interface directly; no inbound ports opened on the ADN network).
Exposes:
- `GET /products?code=&q=&max_stock=` — filterable by exact code, name substring, or a stock ceiling.
  Auth: header `x-ingest-key` (legacy header name, kept so n8n keeps working) must match the agent's `api_key`.
- `POST /query` — `{sql, params, ts, sig}`; enabled only when `signing_secret` is configured. Checks, in
  order: `api_key`, `|now-ts| <= 60s`, `sig = HMAC-SHA256(signing_secret, ts\nsql\nparams)` over the
  exact received bytes, single `SELECT`/`WITH` statement, 30s timeout, 50.000-row cap. Returns `{rows: [...]}`
  with numeric columns as JSON numbers. A leaked `api_key` alone cannot run arbitrary SQL; the signing
  secret lives only in the app's server env and the agent's `config.json`.
- `GET /health` — `{status, db_ok, time}`; never fails to start just because ADN's DB is briefly
  unreachable, so a healthcheck can tell "agent down" apart from "agent up, DB down".

**Cash reconciliation (pull model):** `POST /api/ingest/pull {branch, cajas?, date?, include_checked?, dry_run?}` (cajas default: La Fría 01-05, Colón 01-04)
(header `x-ingest-key` = `INGEST_API_KEY`; date defaults to yesterday in Caracas, and pulling yesterday also catches up non-adjustment PENDING shifts of the 6 days before) → for each caja,
`getShiftWindows` asks Firestore which `register_balances` are `PENDING`; each shift's window is its own
`[open_at, closed_at]` (ADN knows nothing about our employees, so time + caja is the only link) →
`buildCashSummary` runs `ResumenT1`/`ResumenT2` via `adnQuery`, scoped to that exact window, and reduces rows
by `NOMBRE` (`PUNTO DE VENTA` / `BANESCO` / `BANCO EFECTIVO PESOS` / `EFECTIVO BOLIVARES`, summed in `src/utils/cash-methods.ts`: a name can come in two rows) → `applyIngest`
writes only the `_system` money fields and flips `status` to `CHECKED`; it never touches the cashier's own
cash counts. A `PENDING` doc is the only eligible target unless `include_checked` is sent (a deliberate
remediation re-run). A shift where ADN returns no rows is skipped, never posted as zeros. Intended caller:
a daily n8n schedule per branch. New ADN-derived features follow the same shape: SQL in `src/lib/`, call
`adnQuery`, no agent change.

**Sales history for minimum stock:** our own copy of two years of WEEKLY sales per product (units, lines, days out of stock) in Firestore `sales_history` (one string per product, 800 per chunk doc: Firestore caps 40,000 index entries per document, so never store arrays/maps per product), so the minimums do not depend on ADN or its successor. `POST /api/jobs/sales-cache {branch, mode}` (same `x-ingest-key`; n8n `sales-cache-nightly.json`) keeps it current: `fast` every 2 h from 07:00 to 21:00 Caracas (last 2 weeks of sales, one small query, ~7 s) and `full` at 03:30 (last 8 weeks + days out of stock from the `mov_productos_fechadec` ledger, ~17 s); each run rewrites `sales_cache` (derived: last 26 weeks + last year's season) which `/api/inventory/sales` serves to `/[branch]/dashboard/minimos`. First load or rebuild: `npx tsx --env-file=.env.local scripts/sales-backfill.ts <branch>` (13 queries of 8 weeks, off-peak). Only `fetchWeeklySales`/`fetchOutDays` in `src/lib/sales-cache.ts` talk to the sales system: a new system means rewriting those two. Never run these queries per page visit.

**In-app assistant (reads; draft orders and price changes only with her tap):** `/[branch]/dashboard/hoy`, the admin's home: a chat that opens with what needs attention (`/api/today`, no model; `components/assistant/Pending.tsx`), keeps only today's conversation on the device (`utils/chat-storage.ts`) and on phones takes the whole screen → `POST /api/assistant` (admins only, 120 questions a day, tokens per day in Firestore `assistant_usage`). The answer is streamed as one JSON per line (`AssistantEvent`: what it is looking up, each card as soon as its data arrives, then whole sentences). `src/lib/assistant.ts` runs the model through the AI SDK (`ASSISTANT_MODEL` = `provider:model`, default `anthropic:claude-haiku-5-5`); `src/lib/assistant-tools.ts` holds the only things it can look up (the chat does not depend on the store on screen: both stores unless she names one, and a code means that code in each; cajas, productos, ventas, stock_bajo, que_pedir, pedidos; money ones in `assistant-money.ts`: entradas from ADN per day range or per open register, with dollars summed from our shift closings because ADN books them as pesos, descuadres per cashier, gastos). Draft orders (`assistant-orders.ts`: como_se_pide, preparar_pedido) are propose-then-confirm: the tool only builds a card, and `POST /api/assistant/apply` saves its small changes (`utils/order-changes.ts`) on top of the current draft when she taps; only drafts, never send or receive. Tools never write orders or ADN, except two small own-memory ones: `recordar_formato` (Firestore `order_formats`, `src/lib/order-formats.ts`: how a family or one odd product is ordered, unit / pieces per unit / cost / note, only what she says, per family and store, never per supplier; `como_se_pide` and `preparar_pedido` read it) and the price change below. The pedir card groups both stores by her groups and families (accordions, one row per product with each store's stock); its "Preparar pedido de este grupo" asks the chat (no second way to build orders; that message makes `askAssistant` hide the card again and tell the model not to ask "shall I?"); if the unit is unknown the chat asks once per FAMILY (the tool names it; never one question for a whole group). A product that is in neither store goes in only when she says it is new: `nuevo` + store + department, the app proposes the next free code of that department (highest code + 1, `src/utils/new-products.ts`; each store has its own numbering) and `POST /api/assistant/apply` reserves it in Firestore `reserved_codes` (server only) when she confirms, so no other new product takes it and ADN can load it with that code; the order line keeps a note with it. Reservations are never released: once ADN has the product its code is below the catalog's highest. Each tool pushes a typed card (`src/utils/assistant.ts`) that `src/components/assistant/Cards.tsx` renders, so on-screen figures come from the data, not from the model's text. Price changes (owner decision 2026-12-11, for the Christmas season) are the same shape and the app's only ADN writes: `assistant-prices.ts` builds a card per store for ONE product (the other store only through a confirmed link), `POST /api/assistant/price` re-reads ADN, saves the old values in Firestore `price_changes`, opens the agent's write window for that call and closes it, writes the three price columns plus the name's P code (`src/lib/price-change.ts`, `src/utils/price-change.ts`), and `Deshacer` on the card puts them back. A received order's prices go the same way in ONE card (owner decision 2026-12-11): `preparar_precios_pedido` reads the order's line prices (`pricesFromOrder`), shows current vs new and the name with its P, and `apply_batch` on the same route writes them all on one confirmation (max 60, `applyPrices`); costs are never touched. The stock side stays in ADN: the reception note is filled through the Remote Desktop tab (see memory `reference-adn-ui-automation`) and she presses Guardar. Any further write action follows that same shape. Voice: the mic button records a note, `POST /api/assistant/transcribe` turns it into text (`src/lib/transcribe.ts`, 100 a day, audio not stored) and leaves it in the box to check before sending; "Escuchar" calls `POST /api/assistant/speak` (`src/lib/speak.ts`: ElevenLabs `eleven_v4_turbo`, voice Ninoska, same on every device, 20 a day of at most 700 characters, up to 0.5 credits per character on the 30k-a-month Starter plan). Providers chosen on measured quality (2026-12-08): OpenAI for dictation (better Spanish in noise), ElevenLabs for reading answers aloud. Before changing the prompt, the tools or the model run `npx tsx --env-file=.env.local scripts/assistant-eval.ts [provider:model ...] [--verbose]`: 10 fixed scenarios (single questions, follow-ups, order drafts) checked against the data on the cards (figures, search precision, drafts proposed and not saved); `--tools` only calls each tool, no API key needed.

**Product families (what she would reorder together):** Firestore `product_families`, one doc per branch and department (first two digits of the code), families and items as JSON strings (`src/lib/product-families.ts`, pure helpers and tests in `src/utils/product-families.ts`). The model (`claude-haiku-5-5`) proposes them from the product names, batch by batch with similar names together: `npx tsx --env-file=.env.local scripts/product-families.ts <branch> <NN> [--seed]` (only products not placed yet; a few cents per department; never run per page visit). Owner rules (2026-12-11): group by what the product IS, not its material (a foami poster is a poster; the real foami families are the 8 in `--seed`); sizes/formats never mix; a family may have one product; the model may say "por revisar" instead of guessing, and any code it forgets goes to review automatically. States: `ai` proposed, `ok` confirmed by a person (never replaced by the model), `review`. Review screen: `/[branch]/dashboard/grupos` (`/api/product-families`). Draft orders should use these families as their unit; the supplier is never tied to a family (she chooses it each time).

**Product links (same product in both stores):** Firestore `product_links` (server only, `src/lib/product-links.ts`), one entry per real product with its code per branch (null = confirmed not sold there), filled and corrected by hand at `/[branch]/dashboard/relaciones`. The chat, the inventory/minimums pairing and draft orders use it first (`src/utils/link-index.ts`); only undecided products are still paired by name, so a partial list works.

**Payroll (admin only, never in the assistant's tools; plan in `docs/plan-nomina.md`):** rules in `src/utils/payroll.ts` (day = monthly salary / 30, quincena pays 15 days; the shift of each day is decided BY THE SYSTEM from the hours (`shiftOnArrival` / `shiftOnExit` in `utils/payroll.ts`: a full-time person arriving 12:30-16:00 enters as afternoon, a morning arrival leaving by 16:00 is a morning day and later a full one, a morning person arriving late is never re-labelled, from 16:00 it fits no shift): nobody picks it by hand (only the app admin can set `attendance.worked_shift` in the day modal); that day pays / 30 their own salary for that shift (`employees.shift_salaries`, set in Nómina → Sueldos, e.g. 1.500.000 full but 700.000 only mornings) or the BASE of that shift; every anomaly (another shift, lateness, a time that fits no shift, early exit) needs the store administrator's note (`arrival_note` / `exit_note`, enforced in `PUT /api/payroll/day`; `shift_set_by` records who; owner decision 2026-12-15) or the app admin sets `attendance.worked_shift` in the day modal and that day pays / 30 their own salary for that shift (`employees.shift_salaries`, set in Nómina → Sueldos, e.g. 1.500.000 full but 700.000 only mornings) or, if empty, the BASE of that shift, days not worked are plain absences, owner decision 2026-12-15, unpaid absences take a day off, full-shift rest day is paid and worked in a busy season pays one extra day, late = past 30 min from 7:20 / 13:50). Firestore, all server only: `employees` (`salary` = an own monthly amount only for an extra; 0 means the base of the shift, `effectiveSalary` and `SHIFT_BASE_SALARY` in `utils/payroll.ts`; the app admin enters Nómina → Sueldos only to set one, `salary_note`, status `PENDING` for someone who registered at the post), `attendance/{employeeId}_{date}` (arrival, late minutes, their own money in/out and expenses, admin's mark of the day), `payroll_events` (incident, praise, bonus, deduction), `payroll_periods` (closed quincena, saved as it was), `payroll_settings/kiosk_{branch}` (key of the attendance post). **Interim mode (owner decision 2026-12-13): `EMPLOYEE_SELF_SERVICE = false` in `src/utils/payroll.ts`; the employees' post is off (buttons hidden, `/api/kiosk` answers 403) and the store administrator takes attendance herself from the day sheet (arrival with hour and money, lunch out/back and the exit as one tap each with no money count: she checks the money against the paper expense sheet by the registers, which stays the expense record until the station exists, "No vino", and registering new employees, active at once, via `POST /api/payroll/employee` (the app admin alone sets `in_payroll: false` (switch "¿Incluir en la nómina?" in Empleados create/edit, default on; also in the day sheet registration): the person is registered only to charge at a register: they and their cashier user are created at once, and every payroll read ignores them: day sheet, notebook, Sueldos, quincena), and giving an employee their own cashier login from the "Crear usuario de cajera" button of the day sheet, via `POST /api/payroll/employee/user`: role CASHIER, their store, cédula as first password, email name+surname@kb.com, so nobody charges with a shared user like Cajero Prueba), replacing her paper notebook; the future control station (tablet + USB fingerprint reader + native Android app) is planned in `docs/plan-estacion-asistencia.md`.** The text below describes the post as built (it comes back with the flag): The attendance post `/asistencia` (`POST /api/kiosk`) runs on the store's fixed computer, which is also a register's: the store comes from the signed-in cashier or from a key the admin authorizes once in Nómina; employees identify with their ID number (a fingerprint reader later), mark arrival with the money they came with, note expenses (concept optional) and confirm exit with the money they leave with; they are never shown what they "should" have, the admin sees the difference in the day sheet. A user can hold powers on top of `role` in `users.extra_roles` (`rolesOf`, owner decision 2026-12-13: Verónica Cassano is a cashier and the store administrator with one login; Firestore rules still read only `role`, so she keeps cashier access). Role `STORE_ADMIN` (administrador de tienda, owner decision 2026-12-13): only their own store's day sheet `/nomina/dia` (`payrollStaffOf` + `mayUseBranch` in `require-admin.ts`; `RoleGuard` and the navbar hide the rest; never salaries or quincena); there they watch attendance and review money differences; marks and corrections are the app admin's (`PUT /api/payroll/day` with `correct`, old values kept in `attendance.corrections`); the employee never edits what they wrote. The day sheet has a second view, the quincena notebook (`GET /api/payroll/sheet`): one sheet per shift, people in rows and days in columns like the paper notebook, ticks filled by the post; the store administrator records the day (in interim mode: arrival, expenses, "No vino", corrections) and settles exits: nobody leaves unverified (owner decision 2026-12-13). The employee has no exit buttons at all: lunch out, back from lunch and the end of the shift are registered by the administrator from the day modal after she counts their money (`PUT /api/payroll/day` with `lunch_cash` / `end_cash` → `settleRequest` in `lib/attendance.ts`: the day closes with `cash_out` = her count, `exit_approved`; lunch goes to `breaks` with the money verified out and back; the post's `leave` is refused); marking a day (absence, rest) and correcting arrival, exit, money or expenses are the app admin's (server enforced in `PUT /api/payroll/day`), since each employee records those themselves at the post (owner decision 2026-12-13). Texts and warnings on the store administrator's screens (day sheet, post, her windows) never mention pay ("se descontará", "sueldo", "se paga"): that is not her role (owner decision 2026-12-16); pay figures live only in the app admin's Sueldos and Quincena. She notes four kinds (owner decision 2026-12-16; `src/utils/payroll-notes.ts`, `POST /api/payroll/events` with an hour and a day, never a future one): `JUSTIFICATION_SUGGESTION` (seems to have a justified absence), `BONUS_SUGGESTION` (deserves a bonus), `INCIDENT` (did something wrong), `PRAISE` (did something very well); the app admin reads them in Quincena grouped by kind in that order of importance, with a mark per person and a filter, and decides; bonuses and deductions themselves are the app admin's only. Everything of the day is done in ONE place, the notebook `/nomina/dia` (owner decision 2026-12-16): its "Hoy" column (`TodayCell`) shows, by the state of each person, the money they bring + "Llegó" / "No vino" (a confirmation window plus an optional reason for the app admin: the only way she marks a missed day), then "Gastos y salida" / "Volvió del almuerzo" / "Revisar dinero", then "Ya salió"; counts above the table ("por llegar", "trabajando") filter the people; under each name a "+ Anotación" link opens her annotation window. The old "Por marcar hoy" and "En turno hoy" panels no longer exist. The notebook has two tabs (who can arrive at this hour: Mañana y Completo until 12:30, then Tarde; and Todos), the current quincena shows no past-day grid (only "Hoy" plus a red button for money still to review from earlier days; another quincena shows its days), "Ver toda la quincena" opens a roomy read-only view by shift, rows are striped, the shift colors are shared in `src/components/payroll/shift-tone.ts`, and lunch out/back are one-tap buttons in "Hoy" (`/api/payroll/sheet` sends today's arrival, money, expenses and lunch hours). Her words are "anotación/anotaciones" (not "novedad"). `NOTE`/`PERMISSION` are legacy kinds of a first version, only read. Admin screens: `/[branch]/dashboard/nomina` (salaries, approve new people), `/nomina/dia` (day sheet), `/nomina/quincena` (a notebook sheet, compute, close, reopen; only from the 2nd quincena of December 2026 on: `FIRST_QUINCENA`, earlier ones have no data and the server refuses them; "+ Bono" / "− Descuento" shortcut per person, saved as `payroll_events` with today clamped to the quincena; bonuses and deductions are the app admin only, enforced in `/api/payroll/events`). Hoy shows payroll alerts (`src/utils/payroll-alerts.ts`: unjustified absences, money not matching, 3 late arrivals in 15 days, incidents). Queries by date range filter the store in memory to avoid composite indexes.

Validate any change to the summary against a rendered ADN checkout PDF: totals must match to the cent.
(The original FastReport exports and a sample PDF live in git history under `agent/master-machine/`.)

Product query (`productsBaseQuery` in `main.go`) joins `ADN_PRODUCTOS` (product master) → `ADN_PRECIOS`
(**`PRE_PRECIOCOP`**, not `PRE_PRECIO` — the latter is a different base currency needing its own
USD-rate conversion; `PRE_PRECIOCOP` is ADN's own precomputed real POS price) → a `saldoinv` subquery
(`SUM(SALDOF) GROUP BY CODIGO`; `saldoinv` is ADN's own maintained balance snapshot, not a ledger
scan, so each branch's full catalog — La Fría ~10.800 products, Colón 6.679 — answers in ~1-2s. Do
not query `MOV_PRODUCTOS_FECHADEC` directly for this, it's the raw movement ledger and far too slow).

**Consumers:** the n8n Telegram bot's `/consulta <code|name>` (`/products`; both branches queried in
parallel, each with its own Funnel URL but sharing the same api key — deliberate, not an oversight) and the
Next.js app (`POST /query` via `src/lib/adn.ts`). A dashboard low-stock report was discussed but never built.

### Tailscale Funnel — reliability notes
Each branch's master machine runs Tailscale with **Unattended Mode enabled** (keeps the tailnet
connection alive independent of any logged-in session — the earlier root cause of intermittent
"servidor no disponible" after a restart), **key expiry disabled** on the node, and Windows
sleep/power-saving disabled (`powercfg /change standby-timeout-ac/dc 0`, network-adapter power-saving
off — the other half of that same root cause). `tailscale funnel --bg <port>` is the current CLI syntax
(older `tailscale funnel <port> on` is deprecated). Funnel needs a one-time tailnet-level "Funnel enabled"
approval plus the separate "HTTPS Certificates" toggle, both in the Tailscale admin console, before first
use. Public hostnames are `servidor-colon.tail1e64f4.ts.net` and `servidor-la-fria.tail1e64f4.ts.net` — they
follow the Tailscale machine name, so rename the node, don't change the URL consumers.
`adn-agent.exe` is registered as a Task Scheduler task under `SYSTEM` with no execution time limit,
so it survives logoff/reboot without manual restart.

## Data model actually in use

Firestore, not a SQL warehouse — there is no `adn_transactions`/`cash_sessions`/`reconciliations`
tables layer; the single collection the app and the dashboard read/write is
`register_balances` (`src/validations/registerBalance.validations.ts`): one doc per shift, keyed by
`branch` (`la-fria` | `colon`, `src/types/businessBranch.types.ts`), `checkout_number`, `status`
(`PENDING`/`CHECKED`, plus admin-side chip states), `open_at`/`closed_at`, `money.{cop,usd,bs}.*`
(cashier-entered cash counts + the app-written `_system` fields (from ADN via the agent)), and `total_expenses`. `is_adjustment: true` marks a catch-up period closed as-is: excluded from the
dashboard's differences chart, period net and (future) alerts. Related
collections: expenses and mobile payments per shift, each with `is_deleted` soft-delete (see
`src/services/expense.service.ts` / `mobile-payment.service.ts` for the admin edit/delete + balance
resync logic — deleting or editing either must keep `register_balances`' derived totals in sync).

`src/utils/reconciliation.utils.ts` is the one source of truth for the match/diff formula
(`computeRegisterBalanceDiff`, `RECONCILIATION_GRACE_COP`) — used by the dashboard, by
`GET /api/reports/daily-conciliation` (the Telegram `/cuadre` command's data source), and nowhere
else; don't reimplement it inline.

## Permissions (planned, not built)
The roles (`users.role` / `extra_roles`) will be replaced by a per-module permission list on each user, per store; the list decides everything and the role becomes a template. Plan, inventory and migration order in `docs/plan-permisos-por-modulo.md`; to be done in one clean session with both stores closed. Until then roles stay as they are.

## Browser access rules (Firestore)
`firestore.rules` is the rule set for what the browser may touch directly (the server, via the Admin SDK, ignores them): a cashier reads and edits only their own open shift and its expenses and mobile payments, only an admin reads users, employees, providers and notes, and server-only collections (orders, sales history, assistant usage, push subscriptions, reserved codes) are closed. The login screen's user list comes from `GET /api/login-users`, not from Firestore. Storage is ON (Blaze plan, bucket `kb-toodles.firebasestorage.app`): the browser uploads employees' CV/RIF under `employees/`; its rules are `storage.rules` (admins only on `employees/`, everything else incl. `clips/` closed to browsers; until 2026-12-16 the bucket was fully open with `allow read, write: if true`). Publish rules by hand in the Firebase console (not from this repo). Test any change first with `scripts/rules-test.ts` against the local emulators.

## Count videos (La Fría first; Colón when its DVR is set up)
Shifts that do not match (`!isCleanShift`, CHECKED, not adjustment) get the video of their count: the last hour before `closed_at` plus 5 min, from the branch's Dahua DVR (channel per register in `CAMERA_CHANNEL`, `src/utils/clips.ts`; La Fría: registers 1-2 channel 4, 3-4 channel 5, register 5 has no camera; windows on one camera that overlap become one clip). `agent/clipper/` (Go, its own `clipper.exe`, config `agent/deploy/clipper.json` from `clipper.example.json`) runs nightly from Task Scheduler on the master machine after the 00:05 pull: `GET /api/clips/pending?branch=` (header `x-clips-key` = `CLIPS_API_KEY`) → for each window `ffmpeg` pulls the playback over RTSP from the DVR (real time: ~65 min per clip, ~7.5 MB/min, HEVC) → PUT to the signed URL the app gave (the store holds no Storage credentials) → `POST /api/clips/done`. Clips live at `clips/<branch>/<id>.mp4`, Firestore `clips` (status, tries max 3, `balance_ids`); `GET /api/clips/<balance id>` (admins) gives a one-hour link. Deleted after 3 days by the bucket lifecycle rule `scripts/storage-lifecycle.json` (ONLY the `clips/` prefix: never apply a rule to the whole bucket, it holds employees' files). The DVR user is read-only (group user: Search + Live, no System); its clock is Caracas time. Owner decisions 2026-12-16.

## Env vars
| Var | Where | Used by |
|---|---|---|
| `INGEST_API_KEY` | `.env.local` / Vercel + the scheduler's HTTP credential | `/api/ingest/pull` (and the legacy `/api/ingest`, `/api/ingest/shifts`) |
| `REPORTS_API_KEY` | `.env.local` + n8n HTTP Request credential | `/api/reports/daily-conciliation` (Telegram `/cuadre`) |
| `ADN_AGENT_API_KEY` | `.env.local` / Vercel + each `agent/deploy/config.json` `api_key` (both branches share one key) + n8n Telegram credential | agent's `/products` and `/query` (header `x-ingest-key`) |
| `ADN_AGENT_SIGNING_SECRET` | `.env.local` / Vercel + each `agent/deploy/config.json` `signing_secret` | HMAC for `/query`; deliberately different from the api key |
| `ADN_AGENT_URL_LA_FRIA` / `ADN_AGENT_URL_COLON` | `.env.local` / Vercel | Funnel base URLs; `src/lib/adn.ts` calls `<url>/query` |
| `N8N_BS_CASH_WEBHOOK_URL` | `.env.local` | `applyIngest` POSTs `{branch, checkout_number, cashier, date, cash_bs, doc_id}` here when a shift has any `EFECTIVO BOLIVARES` (a cashier mistake); n8n Webhook → Telegram alert. Optional; unset = no alert |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | `.env.local` / Vercel | web push of the morning notice: `/api/push` (device subscriptions, `push_subscriptions`) and `/api/jobs/push` (n8n `daily-push.json`, 08:00; sends only if `/[branch]/dashboard/hoy` has something urgent; first it counts what is worth ordering per store with `restockCount` in `assistant-tools.ts` (same rules as `que_pedir`/Por pedir) and saves it in Firestore `restock_notice/{branch}`, which Hoy shows as one row per store linking to `/[branch]/dashboard/por-pedir`; rows older than 36 h are hidden). Changing the keys means every device subscribes again |
| `ELEVENLABS_API_KEY` | `.env.local` / Vercel | reading answers aloud (`/api/assistant/speak`); Text to Speech permission is enough |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `ASSISTANT_MODEL` | `.env.local` / Vercel | the in-app assistant. Only the key of the provider in `ASSISTANT_MODEL` is needed; without it the assistant answers that it is not configured |
| `CLIPS_API_KEY` | `.env.local` / Vercel + `agent/deploy/clipper.json` `api_key` | `/api/clips/pending` and `/done` (header `x-clips-key`); only lets a store machine cut and report clips. Optional `FIREBASE_STORAGE_BUCKET` (default `<project>.firebasestorage.app`) |
| `FINGERPRINT_KEY` | `.env.local` / Vercel | seals fingerprint templates (AES-256-GCM, 32 bytes base64); without it saving or reading fingerprints fails |
| `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` | `.env.local` | `src/config/firebase-admin.ts` (server-side Firestore) |

## Status
As of 2026-12-05 the pull model is live on both branches: `adn-agent`, `/api/ingest/pull`, the n8n nightly
pull (00:05 America/Caracas) that forwards the app's alert report to the owner's Telegram, the cashier/admin
UI, and the Telegram bot (`/cuadre`, `/consulta`). Both ADN servers are meant to stay on at all times.

Register number: each computer saves its register once in `localStorage` (`caja_<branch>`, set from the cashier screen the first time, changed only by the owner clearing it), so the cashier never picks it: the screen says "Abrir/Continuar turno en la caja #N".

Shift rules: a cashier may hold several registers; a physical register holds one open shift per day. Opening
on a register that already sold with no shift open is a conscious choice (owner decision 2026-12-16, `src/app/[branch]/cajero/page.tsx`,
`getUnclaimedSalesStart` in `src/actions/checkout.actions.ts`): "Sí, son mías" opens the shift at the first sale, "No son mías" opens now and the
answer stays in `register_balances.opening_sales` (the nightly report tells the administrator); if ADN cannot be checked the shift opens
anyway, flagged `opening_sales.unchecked`. Same-day alert and one-tap "extend shift" for loose sales were proposed and NOT built (layers 2 and 3).
A late close is stamped on the
opening day (`src/utils/checkout.utils.ts`); alert rules live in `src/utils/alerts.utils.ts`. Pulling
yesterday also catches up non-adjustment PENDING shifts of the 6 days before. Tests:
`npx tsx --test src/utils/*.test.ts`.

**Punto (card terminal) is judged per register-day, not per shift** (owner decision 2026-12-16; `dayPunto` / `computeBankDiffs(balance, sameDay)` in
`src/utils/reconciliation.utils.ts`, still the one source of the formula): the terminal closes ONE lote a day and the last cashier registers all of it,
while ADN splits sales by shift window. With several shifts the day's lotes are compared with the day's ADN punto and only the LAST shift carries the
difference (earlier ones are partial, "involved"); nothing is judged while another shift of that day is OPEN or PENDING (PENDING counts up to 3 days, older
ones are forgotten phantoms). `PuntoDayChip` explains it in the cuadre detail, daily cuadre, Hoy and the assistant's cajas card; the assistant reads
`nota_punto`/`posibles_cruces`. The close screen compares the day's punto and skips the punto warning for a shift that registered no lote before the
store's close hour (`closeReminderDue`). The nightly report alerts a punto mismatch of the last shift naming every shift involved, and
`bankCrosses` flags a punto shortage and a pago móvil surplus that cancel (possible wrong method, maybe another register). `applyIngest` judges
`first_check` with the register's other shifts (branch filtered in memory: no composite index). Fixing loose sales already in the data: move the late
shift's `open_at` back (back up first) and re-run `POST /api/ingest/pull {date, cajas, include_checked: true}` (the nightly n8n pull only takes PENDING).

Payroll status (2026-12-16, pushed in `bf08202`; annotations can be marked "revisada" by the app admin, Hoy shows unreviewed bonus suggestions): quincena notebook, annotations, day-sheet "Hoy" column and shift colors are live in the code; decisions and the open list are in `docs/plan-nomina.md` (last section). Working rules for sessions here: push to main ONLY when the owner says "sube a main" (run tsc, `npx eslint src --ext .ts,.tsx` and `npx tsx --test src/utils/*.test.ts` first; Vercel fails on ESLint errors); localhost uses the SAME Firestore as production (writes are real: show the exact list before touching cashiers' real data, back up first); do not commit `graphify-out/`; answer the owner in simple Spanish; never mention pay on the store administrator's screens; no dev-server restarts or `.next` deletion (verify with tsc). "Cajero Prueba" is a TEST employee: `in_payroll: false`, no attendance.

Cleanup, only when the owner asks: legacy `/api/ingest` + `/api/ingest/shifts`, the Bs Cash Guard workflow and
`N8N_BS_CASH_WEBHOOK_URL`, the old n8n healthcheck, slow `/consulta` (server cleanup and n8n v2 are DONE; Colón's agent has been live since 2026-12-03). Dropped by the owner: read-only DB
user, Telegram close-shift reminder, per-person ADN users (we only control our own system).
