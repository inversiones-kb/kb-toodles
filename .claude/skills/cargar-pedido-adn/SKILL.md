---
name: cargar-pedido-adn
description: Load one order of the app into one store's ADN (new products, reception note with costs, sale prices, names with their P code, verification). Use when the owner says "carga el pedido", "carga la nota de recepción", "crea los productos y la nota", or gives an order / supplier and a store. Argument - "<supplier or order id> <la-fria|colon>".
---

# Load one order into ADN

One run = one order + one store. Answer the owner in simple Spanish. Run every command from `kb-toodles`.

## Never

- Type a password or PIN. If ADN or Remote Desktop asks for one, stop and ask the owner to sign in.
- Use an office PC or a register. Only **Servidor La Fría** and **Servidor Colón**.
- Change a cost or a sale price on your own. They come from the invoices in the app (screen Facturas).
- Write to ADN with anything except the ADN screens and `scripts/adn-names.ts`.
- Load before the owner asked for this order and this store.
- Press Guardar on a note when its USD total differs from the plan.

## Several agents at once

- **One agent per server.** Two agents in one server share mouse and keyboard and corrupt both documents. So at most two loads in parallel: one La Fría, one Colón.
- Take the lock before `plan` (new codes depend on it) and release it at the end, also on failure:
  `mkdir -p ~/Documents/inversiones-kb/adn-locks && mkdir ~/Documents/inversiones-kb/adn-locks/<branch>`
  If `mkdir` fails, another agent is loading that store: stop. Release with `rmdir`. Never remove a lock you did not take.
- Use your own browser tab (`tabs_create_mcp`). Never drive another agent's tab.
- People also load notes by hand: read the note number on screen right before saving.

## Steps

1. **Order.** The order id is on the invoices (`invoice_imports.order_id`). None yet:
   `npx tsx --env-file=.env.local scripts/adn-order.ts order <branch> "<supplier>"` then again with `--yes`.
2. **Plan.** `npx tsx --env-file=.env.local scripts/adn-order.ts plan <orderId> <branch> <dir> [--start 05=050504]`
   (`<dir>`: a new folder in the scratchpad). It reads the invoices as they are now.
   - It stops on lines without product, cost or pieces per unit. Report them; do not invent values.
   - New codes are highest code of the department + 1. Look at the codes it gives: if one is far from the normal sequence (a typo code exists), ask and use `--start`.
   - Show the owner: new products, price changes, renames, rows, pieces, USD total. Invoice lines marked doubt and not reviewed: ask first.
3. **Server.** `https://remotedesktop.google.com/u/2/access`, open the store's server, bring ADN to front.
4. **New products** (rows `NEW`), one by one. Inventario > Fichero > Productos > Nuevo:
   - Replace the auto code (click field, End, BackSpace x12) with the planned code. Type the name exactly. IVA `GN - GENERAL`. No cost, no price.
   - Guardar > Aceptar. The card jumps to "Precios y Unidades": go back to tab "Opc. Generales" > barcode button > double-click "Código de Barra / Equivalente" > type the same code > Return > close that window. Guardar > Aceptar.
   - Close the card with the window X, not "Salir". Wait 2-3 s per step; if ADN stops answering, stop clicking and wait.
5. **Reception note.** Compras > Transacciones > Notas de Recepción > Nuevo.
   - Supplier: click the code field first, type `0000000000`, Tab, then pick INDEFINIDO (Return, or double-click in the popup).
   - Number `YYYY/MM/DD-NN`, NN = next of today (check the last note on screen). USD radio. Comment `sandro - <supplier>` in lowercase.
   - One row per code, in plan order. Click the empty code cell, type code, Return, check the description. Double-click Cant, BackSpace x8, pieces, Tab, USD cost, Tab, wait 2 s.
   - After about 15 rows the grid scrolls and the new row sits one line higher. Take a screenshot; a wrong click leaves quantity 1 and cost 0.
   - Before saving, compare **rows, pieces and USD total** on screen with the plan. All three must match.
6. **Save and prices.** Guardar > "¿Desea GUARDAR Documento USD?" Sí > "Documento Origen Actualizado" Aceptar > "GUARDADO EXITOSO" Aceptar; "Ajustar Precios" opens. Its checkboxes come ticked; only about 14 rows show, scroll for the rest (one scroll moves one row; after scrolling a `Pre. COP` cell can show a stale value: repaint and zoom before PRECALCULAR).
   - Only rows with `price a > b` in the plan: double-click that row's `Pre. COP` cell, BackSpace x10, type the price, click the description area, zoom to check it (a single click and typing enters nothing).
   - PRECALCULAR (mandatory) > ACEPTAR > Aceptar. Cancelar closes the empty window.
   - Then leave the note screen: Salir > Sí.
7. **Names.** Only if `names.json` has changes:
   `scripts/adn-names.ts arm <branch> 10`, `apply <dir>/names.json --yes`, `arm <branch> 0` (close it even if apply fails). Each with `npx tsx --env-file=.env.local`.
8. **Verify.** `scripts/adn-order.ts verify <dir>/plan.json <noteNumber>` must print OK (quantities, prices, names, P codes, barcodes). Fix what it lists, or report it.
9. **Links.** `scripts/adn-order.ts link <dir>/plan.json` shows new products with the same name in the other store; add `--yes` to link them.
10. Release the lock. Report: order id, note number, rows, pieces, USD, new codes, price and name changes, anything left out. Say only what you read back.

## Remote keyboard

Products marked new may already exist in ADN (La Fría: the app creates them, 2026-12-29): look the code up by SELECT first and create only what is missing.

Spanish layout, Shift / Ctrl / CapsLock are not forwarded. `Ñ` = type `:`; `/` = key NumpadDivide; `-` = key NumpadSubtract; `+` = key NumpadAdd. Names with `"` cannot be typed: create without it and set the name with `adn-names.ts`.

Screen coordinates differ between servers and window sizes: take a screenshot and click what you see.

## Notes from real runs
- "GUARDADO EXITOSO" shows after Aceptar on "Ajustar Precios", not before that window opens.
- In "Ajustar Precios" the mouse wheel may not move the list: use the down arrow.
- A department whose only code is junk (Colón `290385 USAR`) makes `plan` propose highest + 1: pass `--start` with the normal first code.
