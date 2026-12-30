# Crear productos en ADN desde la app: viabilidad

Investigado y probado el 2026-12-29 en La Fría. La función está construida en el código; falta instalar el agente nuevo en La Fría. **Conclusión: viable**, con un cambio en el agente.

## Qué crea ADN al dar de alta un producto

Comparados 110402 y 061027, creados a mano el 24-dic. Todas las tablas son InnoDB.

| Tabla (en este orden, por las llaves foráneas) | Filas | Contenido |
|---|---|---|
| `adn_productos` | 1 | Código, nombre, departamento/grupo/categoría `000001`, IVA `GN`. Solo `PDT_CODIGO` es obligatorio sin valor por defecto, pero hay que copiar los valores que pone ADN (`PDT_ESTADO`, `PDT_TIV_CODIGO`, etc.) |
| `adn_undprod` | 1 | Unidad `UND` |
| `adn_undagru` | 1 | Unidad `UND`, compra y venta |
| `adn_undmulti` | 1 | Múltiplo 1 |
| `adn_barras` | 1 | Barra = código, principal |
| `adn_ubicaprod` | 1 | Almacén `001` |
| `adn_precios` | 1 | Lista `A`; COP, precio base y USD como en `utils/price-change.ts` |

Los triggers de ADN escriben solos el historial de precio y la auditoría. El costo, la existencia y `adn_movpro` los pone la nota de recepción, no el alta.

## Cómo quedó construido (2026-12-29)

- Agente: `POST /write/batch` (`agent/write.go`), varias `INSERT`/`UPDATE` en una transacción; si una no toca exactamente sus filas, no queda nada. La auditoría (`AUDITOR.*`, MyISAM) sí deja rastro de lo revertido.
- App: `src/lib/adn-product.ts`, llamado por `/api/orders/[id]/new-code` cuando la sucursal está en `CREATES_IN_ADN`. Botón "Crear en ADN" en la búsqueda de código de un pedido, con nombre, departamento y precio.
- Si ADN ya tiene un producto con ese nombre exacto, devuelve ese código y no crea otro.
- Falta: instalar el agente en La Fría, una prueba real desde la app, y el chat (todavía solo reserva código).
- Colón: confirmar tablas, elegir su producto de muestra, probar, y añadirlo a `CREATES_IN_ADN` y `TEMPLATE`.

## Sin confirmar

- Si el programa de ADN hace algo fuera de la base (foto, caché, sincronización) al crear.
- Colón: confirmar que las tablas, el producto de muestra y los valores por defecto son iguales.

Hay copias viejas en el mismo servidor (`adn_resp`, `test`, del 31-may-2026). No se sabe para qué las usa ADN: no tocarlas sin saberlo.

## Prueba (2026-12-29)

El dueño aprobó crear **900001 "PRUEBA APP P1"** (La Fría, $1.000, sin costo ni existencia; ningún código de La Fría empieza por 8 o 9). Las 7 `INSERT` por `/write`, copiando las filas de 061027, entraron todas y la consulta de catálogo lo devuelve.

**Resultado: funciona.** Ficha e inventario bien desde el alta. En el punto de venta **no** salía (ni con costo y precio) porque el producto no tenía ningún movimiento; con su primera nota de recepción (2026/12/29-08, 1 unidad) apareció y el dueño lo confirmó.

Pasos para repetirlo:

1. Botón "Crear en ADN" en la app (o `scripts/adn-new-product.ts`).
2. Nota de recepción en ADN con ese código: es obligatoria para que se pueda vender.
3. Verificar por `SELECT` (`saldoinv`, `adn_precios`) y en el punto de venta.

El producto de prueba 900001 quedó con existencia 1: falta dejarlo inactivo desde ADN.
