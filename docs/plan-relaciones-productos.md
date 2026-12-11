# Plan: relación de productos entre La Fría y Colón (próxima sesión)

Estado al 2026-12-09. Nada de esto está construido. Lo que ya existe: el chat empareja por nombre solo
para mostrar las dos tiendas lado a lado (`pairKey` y `mergeByBranch` en `src/utils/assistant.ts`).

## Por qué
Emparejar por nombre es frágil: la "P" del nombre es el precio, así que un mismo producto con otro precio
tiene otro nombre, y dos variantes de la misma familia (por ejemplo "PISTOLA AGUA P5" y "P6") se confunden.
El emparejado actual puede unir productos distintos. Hace falta una relación explícita por código.

En enero ADN se reemplaza y los productos de Colón pasarán a los códigos de La Fría. La relación sirve
mientras tanto, y después como mapa para migrar el historial de Colón sin adivinar.

## Dos inconsistencias por resolver (en este orden de trabajo, pero independientes)
1. **P contra precio, dentro de cada tienda.** El Excel
   `~/Documents/inversiones-kb/adn-names/reporte-precios-administradora.xlsx` (232 productos; las columnas
   `precio_correcto` y `observacion` estaban vacías el 2026-12-09). La administradora decide el precio
   correcto y se aplica de a uno con `scripts/adn-prices.ts` (solo piloto hasta que el dueño apruebe más).
   No depende de la relación: puede ir en paralelo.
2. **Mismo producto con nombre distinto entre tiendas** ("IMP", "LECT" contra "LECTURA", variantes). Se
   resuelve con la relación de abajo, no renombrando en ADN.

## Decisión de diseño: relacionar primero, renombrar después (o nunca)
Con la tabla por código los nombres no tienen que coincidir. Renombrar en ADN es escribir en producción y
dejar filas de auditoría, y ADN se reemplaza en enero. Solo se renombra lo que ayude a la administradora.

## Datos
Colección `product_links` en Firestore, solo servidor (las reglas del navegador la dejan cerrada; rutas
`/api/...` solo para admin).
- Un documento por código de Colón: `colon_code` -> `la_fria_code`, o `none` si no existe en La Fría.
- Un código de Colón apunta a lo sumo a uno de La Fría; uno de La Fría puede tener varios de Colón
  (duplicados en Colón).
- Guarda el nombre de ambos productos en el momento de relacionar, para detectar si un código se reasigna a
  otro producto, además de quién y cuándo lo decidió y si fue automático o confirmado.
- Nunca se arriesga: si hay duda, queda sin relación. No se fuerza una unión.

## Qué se une solo y qué revisa la administradora
Conteos del 2026-12-09 (ADN, ~11.100 productos en La Fría y ~7.100 en Colón):
- ~2.150 pares: nombre igual sin la P, un solo producto por lado, mismo precio. Se unen solos.
- ~1.060 pares: mismas palabras, un solo producto por lado, precio distinto (482 más caros en La Fría,
  578 más caros en Colón). Se propone la unión y ella confirma, en bloque cuando se pueda.
- 248 familias con varias variantes por lado. Siempre las revisa ella, nunca automático.
- Sin candidato en Colón: se marca "no existe en Colón". Si hay un candidato parecido (similitud de
  palabras de 0,75 o más, unos 770 casos; "LECT" contra "LECTURA", errores de escritura), se le sugiere.
- Regla del dueño: en Colón algunos productos se venden más caros, es normal. Que el mismo producto esté
  más caro en La Fría es probablemente un error.

## Pantalla de revisión (en la app, no en Excel)
Tarjetas, pensadas para teléfono y para una administradora poco técnica: el producto de La Fría, sus
candidatos de Colón con precio y existencia, y tres botones: "Es el mismo", "No es el mismo", "No existe en
Colón". Cada decisión se guarda de inmediato.

## Orden de trabajo
1. Diseñar `product_links` y el generador de propuestas; mostrar al dueño los conteos reales antes de
   construir la pantalla. Solo propuestas hasta que ella confirme.
2. Pantalla de revisión y rutas del servidor.
3. Que el chat y los pedidos lean la relación en vez de emparejar por nombre (`mergeByBranch`, los enlaces
   por línea de `purchase_orders` y `product_memory`).
4. Con la relación lista y los precios de ADN: lista de productos más caros en La Fría que en Colón (sin
   los falsos pares de hoy). Hoja con dos pestañas: productos solos a cada lado, y familias dudosas.
5. Enero: usar la tabla como mapa de códigos para migrar el historial de Colón (`sales_history` y otros) y
   luego retirarla.

## Pendiente aparte
- Limpieza de "IMP" y "LECT"/"LECTURA" en los nombres: solo si hace falta, con `scripts/adn-names.ts`
  (vista previa y respaldo; escribir en ADN necesita aprobación y la ventana armada).
- Copia del Excel con columnas extra ("precio en la otra tienda" y una pista): de los 232, 112 no tienen
  pareja en la otra tienda, 22 tienen una pista clara, 89 cobran un tercer precio, 5 coinciden con ADN y 4
  son ambiguos. Mejor esperar a la relación.

## Update 2026-12-09: what was built

- Model: `product_links` stores one entry per real product, `{ id, codes: { branch: code | null } }` (null = confirmed not sold there), in JSON chunks of 500 (about 15 reads per full load). Code in `src/lib/product-links.ts`, API `/api/product-links`. A code can belong to one product only; the server refuses a second owner. Adding a branch means adding a key to the codes map.
- Temporary page `/[branch]/dashboard/relaciones`: counts, "approve the safe ones" (same cleaned name, same price, one product per side), the AI's sure answers, review cards (stock, sales in 6 months, last entry), manual search in La Fría, and a tab with linked products that are cheaper in Colón (probably a wrong price).
- Active product (to hide discontinued noise): has stock, sold in the last 6 months or had a reception note in that time (`isActive`, `src/utils/product-links.utils.ts`).
- AI suggestions: `scripts/link-suggest.ts` goes through the pending active Colón products, shortlists La Fría candidates by loose word match and asks Claude Sonnet which one is the same product (or none). It stores `product_link_suggestions` (code, confidence, reason); it never writes links. The page shows them first; the administrator confirms.
- Next: make the chat and the orders read `product_links` instead of guessing by name; consistent names in ADN (units "50 MT"/"50MT", "REF"/"RF") through `scripts/adn-names.ts`.
