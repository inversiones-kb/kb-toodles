# Contexto Técnico: Control de Efectivo y Prevención de Pérdidas (POS & Retail)

> **Propósito de este documento:** Servir como especificación base para analizar nuestro flujo actual de Punto de Venta (POS) y diseñar la arquitectura, modelos de datos y webhooks/integraciones necesarias para minimizar errores de caja, descuadres y pérdidas por hurto o fraude interno.

---

## 1. Gestión de Efectivo y Cierre de Caja Sin Errores

### 1.1 Hardware de Conteo y Automatización
* **Contadoras Valorizadoras de Denominación Mixta (2CIS):**
  * Escanean billetes mezclados de distintas denominaciones y divisas, validan autenticidad y calculan el monto total más el desglose por denominación.
  * **Integración:** Salida vía puerto serial (`RS-232`), `USB` o red local (`TCP/IP`) enviando tramas de datos (JSON/CSV/Texto plano) con el desglose del conteo hacia el módulo de cierre de caja del POS.
* **Balanzas Contadoras de Efectivo:**
  * Calculan el valor total pesando monedas y fajos de billetes por denominación.
  * **Integración:** Comunicación vía `USB`/`RS-232` o middleware local para poblar automáticamente el formulario de arqueo en el POS, descontando el fondo fijo inicial.
* **Recicladores de Efectivo (Cajones Inteligentes):**
  * Dispositivos cerrados (ej. *Glory, CashGuard, StrongPoint*) que reciben billetes/monedas del cliente, validan y dispensan el vuelto exacto.
  * **Integración:** Comunicación bidireccional vía API REST local, WebSockets o SDK del fabricante (`POS -> Orden de cobro` / `Reciclador -> Confirmación de ingreso y dispensado`).

### 1.2 Flujos y Reglas de Negocio en el POS

#### A. Cierre Ciego (*Blind Drop*)
* **Regla:** El cajero **nunca** visualiza el saldo teórico esperado por el sistema antes de declarar su efectivo.
* **Flujo Técnico:**
  1. Cajero inicia cierre de turno.
  2. POS bloquea consultas de totales del turno para el rol `Cajero`.
  3. Cajero ingresa conteo físico (manual o importado desde balanza/contadora).
  4. Sistema guarda `declared_amount` y lo compara en el backend contra `expected_amount` (ventas en efectivo + fondo inicial - retiros/sangrías).
  5. Si `abs(declared_amount - expected_amount) > tolerance_threshold`, se dispara una alerta de auditoría al supervisor y se exige justificación.

#### B. Sangrías Obligatorias (*Cash Skims*) y Buzones Inteligentes (*Smart Safes*)
* **Regla:** Evitar acumulación excesiva de efectivo en gaveta.
* **Flujo Técnico:**
  1. El POS mantiene un contador en tiempo real `current_drawer_cash`.
  2. Al alcanzar `max_cash_limit`, el POS emite un `WARNING` visual; al alcanzar `hard_block_limit`, bloquea nuevas transacciones hasta registrar un retiro parcial (`cash_drop`).
  3. Si existe un *Smart Safe*, el buzón envía un webhook/evento al depositar el sobre, acreditando el monto al cierre del cajero automáticamente.

#### C. Integración Directa POS ↔ Pinpad / Terminal Bancario
* **Regla:** Eliminar el tipeo manual de montos en puntos de venta bancarios.
* **Flujo Técnico:**
  * El POS envía `amount`, `currency` y `transaction_id` al Pinpad mediante protocolo local (Serial/TCP/HTTP local).
  * El POS queda en estado `AWAITING_PAYMENT` hasta recibir respuesta aprobada (`auth_code`, `last_4_digits`, `reference`) para emitir la factura.

---

## 2. Detección de Fraude Interno y Prevención de Pérdidas

### 2.1 Motor de Auditoría de Excepciones (POS Event Logging)
Registrar como eventos auditables de alta prioridad (con timestamp, `cashier_id`, `pos_id` y `supervisor_override_id` si aplica):
* `DRAWER_OPEN_NO_SALE`: Apertura manual de gaveta sin transacción asociada.
* `ITEM_VOID_AFTER_SCAN`: Eliminación de líneas ya escaneadas en un ticket abierto.
* `TRANSACTION_CANCELLED`: Cancelación completa de una venta en curso.
* `MANUAL_DISCOUNT_APPLIED`: Aplicación de descuentos o cambios manuales de precio.
* `RETURN_WITHOUT_RECEIPT`: Devoluciones sin ticket original asociado.
* **Lógica de Alertas:** Comparar la frecuencia de estos eventos por cajero frente a la desviación estándar del resto de cajeros en la misma tienda/turno.

### 2.2 Superposición de Datos POS en Video (POS + CCTV Integration)
* **Arquitectura:** El POS transmite cada línea de evento (`SCAN`, `VOID`, `SUBTOTAL`, `PAYMENT`, `DRAWER_OPEN`) en tiempo real vía `TCP/UDP` o `WebSockets` hacia el servidor NVR/VMS (ej. *Hikvision, Dahua, Milestone, Genetec*).
* **Resultado:** El sistema de video indexa el texto del ticket sobre la grabación de la cámara cenital de la caja, permitiendo buscar grabaciones por número de factura, SKU o eventos sospechosos (ej. *sweethearting* o simulación de escaneo).

### 2.3 Visión Artificial (*Computer Vision*) y Verificación de Peso
* **Visión Artificial en Línea de Cajas:**
  * Cámaras con inferencia en el borde (*Edge AI*) detectan artículos no escaneados que pasan hacia la zona de empaque o artículos ocultos en la parte inferior del carrito (*BOB - Bottom of Basket*).
  * **Integración:** Envío de evento `ALERT_UNSCANNED_ITEM` vía API local al POS para pausar el cobro o notificar discretamente al supervisor.
* **Básculas de Verificación (Autopago / Self-Checkout):**
  * El catálogo de productos incluye `expected_weight_grams` y `weight_tolerance_grams`.
  * Tras cada `ITEM_SCAN`, el POS espera que el delta de peso en la plataforma de empaque coincida con el peso registrado antes de habilitar el siguiente escaneo.

### 2.4 Seguridad Física Integrada en Punto de Venta
* **Desactivación EAS acoplada al Escáner:** El escáner bióptico desactiva etiquetas antihurto únicamente cuando el POS confirma lectura válida del código de barras.
* **Antenas de Salida (EAS) + Cámaras:** Al dispararse una alarma en puerta, el controlador EAS envía un pulso digital o webhook al VMS para marcar el clip de video y notificar a seguridad.

---

## 3. Guía de Prompts / Preguntas para Analizar con Claude Code

Puedes usar las siguientes instrucciones con Claude Code sobre tu repositorio actual:

1. **Mapeo de Arquitectura:**
   > *"Revisa la estructura actual de nuestro POS y dime cómo implementamos actualmente el cierre de caja, el manejo de eventos de auditoría (anulaciones, aperturas de gaveta) y las integraciones con hardware externo (impresoras, balanzas, pinpads)."*
2. **Diseño de Cierre Ciego y Sangrías:**
   > *"Propón los cambios en el esquema de base de datos y en los endpoints del backend para soportar Cierre Ciego (Blind Drop) y bloqueos por límite de efectivo en gaveta (Cash Skims)."*
3. **Stream de Eventos para CCTV / Auditoría:**
   > *"Diseña un bus de eventos o servicio ligero (TCP/WebSockets/Webhook) que emita en tiempo real las acciones de caja (escaneos, anulaciones, apertura de gaveta) para integrarlo con nuestro sistema de cámaras NVR y motor de alertas."*
4. **Abstracción de Hardware de Efectivo:**
   > *"Crea una interfaz/adaptador genérico en nuestro código para recibir conteos automáticos desde una contadora valorizadora o balanza de efectivo (vía Serial/USB o archivo/API local) al momento del arqueo."*