# Recepción de mercancía (pedidos a proveedores)

Estado (2026-12-22): construido y pasa tsc, eslint y tests, **pero la pantalla de la admin, el conteo con fotos, la cámara y las transiciones de estado NO se han probado en un navegador con datos reales.** Probar primero con un pedido de prueba (localhost usa el mismo Firestore que producción).

## Flujo (decisiones del dueño, 2026-12-18 a 2026-12-22)
1. La admin crea el pedido (Borrador) y lo envía (**En camino**). Las notas de recepción de ADN se cargan por adelantado por temporada (`adn_loaded`): eso NO significa que la mercancía llegó.
2. La mercancía llega al depósito de CADA tienda. Un dispositivo del depósito abre `/<tienda>/recepcion` (público, sin login). El empleado se identifica con su **cédula** (`employees.doc_number`, misma tienda, no terminado/suspendido: queda enlazado con nómina). Toca **"Sí, ya llegó"** → hora y cédula quedan en `arrival[tienda]` → **En el depósito**.
3. El empleado cuenta **a ciegas** (nunca se le envía la cantidad pedida), en unidades sueltas, con **foto obligatoria de la muestra** de cada producto (cámara propia con getUserMedia, `components/reception/CameraCapture.tsx`; fotos en Storage `reception/<tienda>/<pedido>/<linea>.jpg`, se conservan por ahora). Autoguardado optimista. "Terminar conteo" → **Contado** (`reception[tienda].done`).
4. La admin revisa **por tienda** contra la factura (`/[branch]/dashboard/pedidos/[id]`): primero los productos con problema (diferencia, "volver a contar", nota); los que coinciden quedan plegados en tiles con foto y "Marcar todos como revisados". "Terminar revisión de <tienda>" → **Rectificado** (`reviewed[tienda]`). Puede pedir "volver a contar" por producto (`line.recount`).
5. Lista para cargar en ADN (código, nombre, cantidad correcta, "Copiar lista"). "Marcar como cargado en ADN" → **Cargado en ADN** (`adn_done[tienda]`), solo control nuestro: el ADN lo carga una persona por la interfaz de ADN (escritorio remoto, ver memoria `reference_adn_reception_notes_flow`).

## Modelo
- `src/utils/order-stage.ts` (puro, con test): etapa de cada tienda (`SENT/ARRIVED/COUNTED/REVIEWED/LOADED`) = `stageOf(order, tienda)`; `derive()` da el estado del pedido = el de su tienda MÁS ATRASADA. Una tienda nunca bloquea a la otra en nada que pueda hacer.
- Estados del pedido: `DRAFT, SENT, ARRIVED, COUNTED, RECTIFIED, LOADED` (`ORDER_STATUSES`). Solo DRAFT/SENT vienen del editor; el resto lo calcula el servidor (`orders-db.ts` `orderFields` + `derive`) y se guarda también en `stages`.
- Campos del pedido: `arrival`, `reception` (quién contó, `done`), `reviewed`, `adn_done`, `adn_loaded`, `stages`. De cada línea: `counted` (unidades del empleado, en la unidad del pedido), `recount`, `photo`, `verified` (por tienda), `received` (cifra final de la admin).
- Pedidos viejos con solo `status` (RECTIFIED/LOADED/RECEIVED) se tratan como revisados/cargados/llegados en todas sus tiendas (`withLegacy` en `orders-db.ts`); no se migró ningún dato.
- `keepWarehouse` (`orders-db.ts`): al guardar el editor se conservan `counted/photo/recount/arrival` del servidor, para que una página vieja de la admin no borre lo del depósito. La admin refresca cada 15 s (`orderStore.refresh`).
- Rutas: `POST /api/reception` (cédula → pedidos en camino de esa tienda con 3 nombres de producto, nunca cantidades), `POST /api/reception/[id]` (`get|arrive|save|photo`), `GET /api/orders/[id]/photos` (admin, URLs firmadas de 1 h).
- `inTransit()` cuenta como "aún en camino" lo cargado por adelantado en ADN de una tienda cuya etapa sigue en `SENT` (`minimos` muestra "N del stock aún en camino").

## Reglas de UI acordadas
- Empleado, móvil primero: cédula centrada, inputs con borde grueso, spinners centrados, cabecera compacta fija, "unidades" (no "piezas"), tarjetas de pedido con jerarquía (proveedor en blanco, el resto en gris), sin repetir "Toca cuando llegue".
- Admin no técnica: español simple, una pantalla por estado, cabecera fija discreta (proveedor · factura · estado · "⋯"), tres vistas con dos tiendas (una tienda / las dos juntas = una sección por tienda / por pestañas), "Corregir productos" y "Volver a borrador" en el "⋯". Nunca mencionar pagos en pantallas de la administradora de tienda.

## Pendiente / ideas no construidas
- Probar todo en el navegador (empleado: cédula, ya llegó, conteo, cámara; admin: revisión, terminar, cargar en ADN, vista de tres modos, refresco automático).
- Alerta en "Hoy"/push cuando un empleado termina de contar o cuando una tienda queda "En el depósito" sin contar.
- Llegadas parciales ("llegó otro envío"): hoy se resuelve con "Pedir que cuenten de nuevo".
- Avance de unidades llegadas frente a pedidas ("Llegó 75%") en la tarjeta de cada tienda y en la lista.
- Alternativa a la cámara si el permiso se niega (galería); borrar fotos al rectificar (el dueño no ha decidido); vaciar un conteo borrando la caja.
- Que el asistente conozca el stock "aún en camino".
- Cuando exista la estación con lector de huellas (`plan-estacion-asistencia.md`), la identificación de `/recepcion` puede usar la huella en vez de la cédula (el contrato es el mismo: quién es → `employees`).
