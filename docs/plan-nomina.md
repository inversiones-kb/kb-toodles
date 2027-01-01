# Plan: control de nómina (borrador 2026-12-12)

Objetivo: que Toodles lleve la nómina del local y la quincena se calcule sola, en lugar del cuaderno. Solo la
administradora y el dueño lo ven (mismo usuario admin). Los sueldos NO pasan por el chat ni por sus herramientas.

## Reglas dadas por el dueño
- Sueldo mensual por turno: mañana 600.000 (7:20–14:00), tarde 700.000 (13:50–21:00), completo 1.400.000 (7:20–21:00). La hora final
  es el cierre de la tienda: no es la hora de salida (limpian y organizan después).
- Cada empleado tiene su sueldo en su documento (`employees.salary`); hoy no se usa ni está al día: primero actualizarlo.
- Valor del día = sueldo de la quincena / 15. Cada día no trabajado descuenta ese valor.
- Bonos por trabajo destacado. Alertas por faltas no justificadas e incidentes.
- Control para TODOS los empleados, no solo cajeras. Hoy `employees` solo tiene las de caja.
- Dinero personal del día (distinto del dinero de la caja): con cuánto llegan, gastos personales durante su estancia y con cuánto
  salen; debe cuadrar. Las cajeras lo registran aparte de lo de la caja.
- Registro rápido: que un empleado nuevo se registre solo al llegar, en dos pasos (lo mínimo ahora, el perfil completo después).

## Reglas confirmadas (2026-12-12), en `src/utils/payroll.ts` con pruebas
- Valor del día = sueldo mensual / 30; la quincena paga 15 días (1-15 y 16-fin de mes).
- Solo el turno completo tiene 1 día de descanso semanal, pagado. En temporada fuerte (Navidad) no descansan y ese día se paga doble
  (un día extra). Una hora de almuerzo al mediodía, no se descuenta.
- Falta sin justificar: descuenta el día. Si hay justificación, la administradora lo ajusta y decide si ese día se paga o no.
- Llegada tarde: se anota la hora de llegada y se compara con el inicio del turno (7:20 / 13:50); tolerancia inicial 30 min; alerta
  cuando se repite.
- Dinero personal: solo pesos (para que nadie saque de una caja sin autorización).
- Sueldo: base por turno (600.000 / 700.000 / 1.400.000) como sugerencia; el `salary` de cada empleado manda y se puede subir por
  experiencia o rol, con una nota del motivo. Cada quincena cerrada guarda el sueldo que usó, así un cambio no altera las pasadas.

## Pendiente de definir
- Cómo se marca la "temporada fuerte" (rango de fechas que pone la administradora).
- Cuántas llegadas tarde en cuántos días disparan la alerta.

## Datos (Firestore, solo servidor con Admin SDK; la app los lee por rutas de admin)
- `employees` (ya existe): usar `salary`, `shift`, `branch`, `status`. Nuevo estado `PENDING` (registro rápido sin revisar) y campo
  `position`. El registro rápido crea solo nombre, apellido, cédula, teléfono, tienda y turno; el resto se completa después.
- `attendance/{employeeId}_{YYYY-MM-DD}`: turno del día, `in_at`, `out_at` (solo informativa), estado (presente, falta
  justificada, falta sin justificar), minutos tarde (contra 7:20 o 13:50), origen (admin o quiosco), nota, y el dinero personal del
  día (`cash_in`, gastos pequeños, `cash_out`).
- `payroll_events/{id}`: empleado, fecha, tipo (llegada tarde, incidente, exaltación, bono, descuento), monto y nota.
- `payroll_periods/{YYYY-MM-Q}`: se calcula al vuelo desde asistencia + eventos; al cerrarla la administradora, se guarda la foto
  (sueldo base de la quincena, días descontados, bonos, descuentos, neto) para que no cambie después.

## Fases
1. **Empleados al día:** pantalla para poner el sueldo de cada uno, `position`, y registro rápido (un enlace/pantalla a la que se entra
   sin cuenta desde un dispositivo autorizado en la tienda; queda PENDING hasta que la administradora lo aprueba y le pone sueldo).
2. **Hoja del día (reemplaza el cuaderno):** la administradora marca cada día turno, falta o tarde por empleado con un toque.
3. **Eventos, alertas y cierre de quincena:** incidentes y bonos, alertas de falta sin justificar e incidentes (misma vía que las
   alertas de cajas), pantalla de quincena con el detalle día por día, ajustable antes de cerrar.
4. **Dinero personal del día** (llegada, gastos, salida) y quiosco de entrada/salida con PIN por empleado.
5. **Huellas:** requieren un reloj biométrico dedicado (la huella del navegador no distingue a quién pertenece). Se evalúa al final.

## Riesgos y decisiones
- El registro rápido sin cuenta es una puerta abierta: por eso solo desde un dispositivo autorizado por la administradora, con límite de
  intentos, y el empleado no cuenta para nómina hasta que se apruebe.
- Datos agnósticos de ADN (se reemplaza en enero): nada de esto depende de ADN.
- Reglas de Firestore: colecciones nuevas cerradas al navegador (solo servidor). Probar con `scripts/rules-test.ts` si se tocan.

## Cambio de rumbo (2026-12-12): puesto de asistencia, sin enlace de registro
- No hay enlace de registro. En cada local hay UN computador definido (el "puesto", `/asistencia`) que la administradora autoriza una vez desde
  Nómina: guarda una llave por tienda (`payroll_settings/kiosk_{branch}`); sin ella el puesto no funciona. "Quitar el acceso a los demás" cambia la llave.
- Allí cada empleado se identifica con su cédula (después, huella), marca su llegada con el dinero con el que llega, anota sus gastos y confirma su salida con el
  dinero con el que se va; la diferencia (llegó con − gastos − salió con) queda guardada y se avisa en la hoja del día.
- Primera vez: pide solo nombre, apellido, cédula y turno (la tienda es la del puesto). Queda "por aprobar" hasta que la administradora le pone el sueldo.
- Datos: `attendance/{employeeId}_{YYYY-MM-DD}` (llegada, minutos tarde, dinero, gastos, salida, estado del día). La hoja del día
  (`/[tienda]/dashboard/nomina/dia`) deja a la administradora marcar presente, falta (con o sin justificación y pago), descanso o descanso trabajado.
- La cédula sola no prueba quién es: por eso el puesto está en el local y la hoja del día se revisa; la huella llegará con un lector dedicado.

## Contrato del lector (fase 4, huella)

La página nunca toca el USB: habla con un programa pequeño del computador de la tienda (Go, `127.0.0.1:8099`, mismo contrato para cualquier marca; solo cambia el SDK por dentro).

- `GET /health` → `{ok:true}` si hay lector conectado.
- `POST /enroll` `{}` → espera un dedo y devuelve `{template}` (texto base64). Se llama 3 veces por persona.
- `POST /identify` `{candidates:[{id, templates[]}]}` → espera un dedo y devuelve `{id}` de quien coincide, o `{id:null, reason:"timeout"|"nomatch"}`.
- El programa debe permitir CORS solo desde el origen de la app y no guardar nada en disco.

Servidor: plantillas (nunca imágenes) cifradas con AES-256-GCM en Firestore `fingerprints/{employeeId}`; clave `FINGERPRINT_KEY` (32 bytes en base64, solo servidor: `openssl rand -base64 32`). Cada puesto recibe solo las huellas de su tienda (`POST /api/kiosk {action:"templates"}`) y, al reconocer una, pide `{action:"identify"}`; la marca guarda `method_in/method_out` = `huella|cedula`. Sin lector la cédula sigue funcionando (respaldo). Registro: Nómina → Sueldos → «Registrar huella» (3 lecturas, desde el computador de esa tienda).

Pendiente: el programa del lector (depende del modelo y su SDK) y `FINGERPRINT_KEY` en `.env.local`/Vercel.

## Decisiones 2026-12-13
- El sueldo (`employees.salary`) es MENSUAL y se paga en dos quincenas (la quincena paga 15 días de sueldo/30). El formulario antiguo decía "Sueldo quincenal": ya dice mensual. Los valores guardados antes con esa etiqueta hay que revisarlos uno a uno en Nómina → Sueldos (la pantalla muestra la diferencia contra la base del turno).
- Los empleados terminados no cuentan en puesto ni quincena; el registro (status TERMINATED) se conserva como historial.
- El personal que falta se registra solo en el puesto de asistencia (cédula, nombre, apellido, turno) y queda "Por aprobar".
- "Cajero Prueba" se eliminará cuando el chat pueda crear un usuario de cajero para un empleado de prueba y desactivarlo si no pasa la prueba; mientras tanto no cobra (dejar su sueldo vacío lo saca de la quincena).

## Decisiones y estado 2026-12-15 / 16 (modo interino: Verónica toma la asistencia)
- **Sin autoservicio** (`EMPLOYEE_SELF_SERVICE = false`): la administradora de tienda (Verónica) registra llegada, almuerzo, salida, "No vino" y empleados nuevos desde el cuaderno `/nomina/dia`. ~~Los gastos siguen en la hoja de papel hasta que exista la estación.~~ (2026-12-17: Verónica registra los gastos de cada persona al momento, en el modal del día, y cuenta su dinero a la salida; la app calcula la diferencia.)
- **Turno del día lo decide el sistema por las horas** (`shiftOnArrival`/`shiftOnExit`); toda anomalía pide nota de la administradora; solo el admin de la app fija `worked_shift`. Sueldo por turno en `employees.shift_salaries`.
- **Primera quincena visible: 2ª de diciembre 2026** (`FIRST_QUINCENA`); las anteriores no tienen datos y el servidor las rechaza.
- **Anotaciones de Verónica (4 tipos, `utils/payroll-notes.ts`):** `JUSTIFICATION_SUGGESTION`, `BONUS_SUGGESTION`, `INCIDENT`, `PRAISE`. La admin las lee en Quincena agrupadas y por importancia y decide; bonos y descuentos son solo del admin de la app. Vocabulario: "anotación", no "novedad". Los textos de Verónica nunca hablan de pagos.
- **Un solo camino por acción:** columna "Hoy" del cuaderno (llegó con dinero, No vino con motivo opcional, almuerzo ida/vuelta (desde 2026-12-17 cada uno en su ventana con conteo, ver abajo), gastos y salida, revisar dinero) y "+ Anotación" bajo cada nombre. Ya no existen "Por marcar hoy" ni "En turno hoy".
- **Cuaderno (`/nomina/dia`):** dos pestañas (quién puede llegar a esta hora: Mañana y Completo hasta las 12:30, luego Tarde; y Todos), filas con rayas, color por turno compartido (`components/payroll/shift-tone.ts`), tooltip con el nombre completo, la quincena actual NO muestra cuadrícula de días anteriores (solo "Hoy" y un botón rojo "Dinero por revisar · día" para pendientes), otra quincena sí muestra sus días, y "Ver toda la quincena" abre una vista amplia de solo lectura por turno. Decisión: Verónica solo trabaja el día; el calendario es de la admin.
- **Quincena (`/nomina/quincena`):** hoja tipo cuaderno con acordeón por turno, "Total proyectado" (días por marcar cuenta solo hasta hoy), modal de detalle con "cómo se arma el neto", motivos sugeridos para bonos (últimos 8), fechas "mié 16 dic", locale es-VE (DD/MM/YYYY).
- **Datos reales tocados:** se borró la asistencia equivocada de Deisy del 16-dic (copia en scratchpad de esa sesión). Cajero Prueba (empleado de prueba, id `CCtlrA42zUViG5XER7hx`) quedó con `in_payroll: false` y sin asistencia (2026-12-16).

### Para seguir (actualizado 2026-12-16)
- Hecho: anotación "revisada" (PATCH `/api/payroll/events`, solo admin; dar un bono desde una sugerencia la marca sola), línea de Hoy "N sugerencias de bono sin revisar", buscador de Sueldos sin acentos.
- Confirmar con Verónica la ausencia del 15-dic de Yoneiker (FULL, marcado ABSENT; el 14 vino 07:33). Franyerlin (mañana) quedó TERMINATED el 2026-12-16, así que sus faltas del 14 y 15 son esperables. Desde el 12-dic las cajas de la mañana salen a nombre del usuario compartido "Cajero". Corregir antes de cerrar la quincena.
- Si un toque de "Fue a almorzar" por error molesta: confirmación o deshacer.
- Estación de asistencia (tableta + ZK9500) en `docs/plan-estacion-asistencia.md`; permisos por módulo en `docs/plan-permisos-por-modulo.md` (sesión limpia, tiendas cerradas).

## Decisiones y estado 2026-12-17 (subido a main)
- **Tardanza:** los minutos cuentan desde las 7:35 (mañana y completo; la tarde desde 13:50). Es "tarde" (alerta, nota obligatoria, marca del cuaderno) pasados 15 min de eso en la mañana (después de las 7:50) y 30 en la tarde (después de las 14:20): `LATE_FROM`, `LATE_ALERT_MIN`, `lateAlert` en `src/utils/payroll.ts`. La salida temprana sigue tolerando 30 min. Los registros anteriores al 17-dic conservan `late_min` contado desde las 7:20 (son previos a la primera quincena); los de la mañana del 17-dic se recalcularon.
- **Hora de llegada de hoy:** por defecto la del sistema al momento de pulsar (sin tocar, no hay nada que escribir); se puede escribir otra (reloj junto a «Llegó» en Hoy, o el campo en la ventana de llegada): nunca futura, más de 10 min antes pide motivo, y `arrival_logged_at` guarda cuándo se anotó.
- **Dinero de cada persona:** ventana «Dinero» con dos pestañas (Gasto / Le entró dinero, `income`). Una sola fórmula, `cashDay`: llegó con + ingresos − gastos. Turno completo = dos cuentas individuales: al salir a almorzar Verónica cuenta (siempre; la app no lo obliga) y la mañana queda cerrada; al volver escribe con cuánto vuelve (`breaks[].back_cash`, botón «Lo que le quedó» para el caso normal) y la tarde empieza desde ahí. Cada parte contada guarda su diferencia (`cash_parts`) y el día se marca para revisión si cualquiera no cuadra (`cashOff`, `cashDiffWords`: «Mañana: faltan $X · Tarde: sobran $Y»); `cash_diff` es solo la suma.
- **Datos reales corregidos hoy:** salida equivocada de Yoneiker pasó a almuerzo 14:00–15:11; `back_cash` de Erik 8.500, Maikol 145.000 y Yoneiker 24.000; `late_min` de 11 llegadas de la mañana.
- **Para seguir:** probar en pantalla con «Cajero Prueba» (la ventana Dinero, almuerzo con conteo, llegada con otra hora; no se vio en pantalla); la corrección manual («Corregir llegada o salida») edita gastos pero no ingresos; decidir si el conteo al almuerzo debe ser obligatorio en la app; revisar con Verónica el botón «Dinero» (antes «Gastos»).

## Decisiones y estado 2026-12-31 (primera quincena pagada)
- **Último día de la quincena = día de pago.** Los pagos se preparan con antelación: la admin entra el último día, el día de hoy cuenta como un día normal del turno de cada persona (con o sin salida) y no se imprime con días sin marcar (`/nomina/recibos?vivo=1`, botón «Recibos de hoy»). Se puede cerrar ese mismo día; si cambia algo, se reabre.
- **Adelantos** (`payroll_events` tipo `ADVANCE`, solo admin de la app): se restan del neto; el recibo impreso muestra el total (script `--total`), no el adelanto.
- **Bonos de descanso no tomado** («Reconocimiento: N días de descanso que no tomaste») y **día completo reconocido** (`attendance.full_credit`, botón «Pagar el día completo de su turno» en el día): se ven en el recibo para motivar al personal.
- **Anotaciones «Hizo algo mal» salen al final del recibo** (recuadro «Llamado de atención»): quitar las equivocadas antes de imprimir.
- **PENDIENTE (pronto):** quien se va antes del día de pago (caso Yoneiker) se paga el mismo día que se va; hace falta que Verónica lo vea/dispare desde su pantalla (liquidación al salir: cálculo hasta ese día, recibo y marca de «ya pagado», `left`), sin cifras de sueldo en sus pantallas salvo lo que se decida con el dueño.
