# Plan: alertas de cuadre de caja (próxima sesión)

Estado al 2026-12-04. Fase 1 implementada; el resto, no.

## Objetivo
Saber pronto cuándo una cajera se equivoca (para llamar la atención o capacitar) y
detectar posibles robos o salidas de dinero sin control.

## Lo aprendido al ponernos al día en Colón
- Diferencias de cajas distintas el mismo día suelen compensarse (09-05, 09-18): fondo de
  apertura mal contado o préstamo entre cajas. También entre días (09-17 / 09-19, y
  10-21 / 10-22 en caja 3).
- Abrir el turno tarde en la app dejaba ventas fuera de la ventana y generaba falsos
  sobrantes grandes (11-03, 11-06). Regla obligatoria: abrir antes de la primera venta y
  cerrar después de la última.
- La caja 2 registró cobros como "EFECTIVO BOLIVARES" en noviembre y principios de
  diciembre (situación extraordinaria; se conciliaron con tasa fija 3). Un turno nuevo
  con bolívares toma por defecto la tasa de ADN, no 3.
- 30-11: ADN no tiene movimientos, pero hay 2.607.700 COP contados (3 turnos en PENDING).

## Decidido
- Fase 1 implementada en `src/utils/alerts.utils.ts` (la devuelve `/api/ingest/pull` en `report`):
  umbrales 3.000 / 20.000 COP, compensación con neto del día dentro de ±10.000, solo al chat del
  dueño, mensaje siempre.
- Fase 2 implementada: ventas fuera de todo turno (5 o más, margen de 10 min), turno abierto
  después de vender, y 3 faltantes de más de 20.000 de la misma cajera en 7 días.
- **No** se creará un usuario MariaDB de solo lectura: el dueño decidió que las barreras del
  agente (firma + solo SELECT/WITH) son suficientes.
- Las alertas corren a **medianoche (hora de Caracas)**, después del pull del día que acaba de cerrar.
- Los turnos con `is_adjustment: true` (Colón hasta el 2026-12-02; La Fría cuando se ponga al día)
  quedan fuera de alertas, del neto del periodo y del gráfico de diferencias.

## Alertas propuestas (calculadas tras el pull diario, enviadas por Telegram vía n8n)
| Alerta | Condición | Severidad |
|---|---|---|
| Diferencia de turno | abs(diff) sobre un umbral; incluir cajera y caja | media |
| Compensada | el neto de las cajas del día (o día siguiente) queda dentro de tolerancia | baja: capacitar |
| Faltante sin compensar | neto negativo sobre un umbral alto | alta |
| Faltante repetido | misma cajera o caja con varios faltantes en N días | alta |
| Ventas fuera de turno | ADN tiene movimientos de la caja fuera de [apertura, cierre] | media |
| Usuario de ADN sin turno | `DCL_USUARIO` cobra en una caja sin turno en la app que cubra esas horas (causó faltantes falsos en La Fría, nov. 2026) | alta |
| Turno abierto después de vender | la ventana del turno no tiene ventas en ADN pero la caja sí vendió ese día; incluir hora de la primera y última venta (La Fría caja 1, 03-12) | alta: es error de apertura, no faltante |
| Turnos solapados / sin cerrar | dos turnos de una caja se cruzan, o queda OPEN al día siguiente | media |
| Bolívares en efectivo | cash_system > 0 (ya existe webhook) | media |
| Dinero sin datos en ADN | turno contado y ADN sin filas | alta |
| Operación | pull con status distinto de 200, o agente con db_ok false | alta |

## Reglas de diseño
- Reutilizar `computeRegisterBalanceDiff` (`src/utils/reconciliation.utils.ts`); no copiar la fórmula.
- La compensación solo informa. Nunca mueve montos entre turnos ni toca lo contado por la cajera.
- Una salida de dinero legítima debe quedar registrada como gasto; si no, cuenta como faltante.
- Un resumen diario en vez de un mensaje por turno; una carga histórica no dispara alertas.

## Otra sesión: prevención de errores
Explorar opciones para que no se cobre en ADN sin turno abierto en la app.

## Preguntas abiertas
- Umbrales (hoy la tolerancia de cuadre es 3.000 COP).
- Quién recibe cada severidad.
- Si se guarda una nota o justificación del admin por turno.

## Pendientes previos
1. La Fría: instalar `adn-agent`, quitar `StockServer` y `MasterMachineDaily`, poblar sus pendientes.
2. n8n: `POST /api/ingest/pull` diario por sucursal (primera prueba del pull desde Vercel).
3. (Descartado) usuario MariaDB de solo lectura.
4. `/consulta` lento en Telegram.
5. Eliminar `/api/ingest` y `/api/ingest/shifts` cuando ambas sucursales usen el pull.
