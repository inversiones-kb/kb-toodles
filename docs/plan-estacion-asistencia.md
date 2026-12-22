# Estación de control de asistencia (tablet + lector de huellas)

Estado (2026-12-13): **plan guardado, aún sin construir.** Mientras tanto se trabaja en modo provisional (ver abajo).

## Por qué
El puesto actual (`/asistencia/[tienda]`) corre en el computador de la cajera, que no es de fiar para esto: mezcla sesiones y turnos de caja con la asistencia. Se quiere un aparato dedicado, con pantalla táctil, que sirva para toda la nómina (llegada, dinero, gastos, almuerzo, salida), no solo para marcar huella.

## Idea
- **Tablet Android fija** en la tienda, en modo quiosco, siempre cargando.
- **Lector USB de huellas** conectado por OTG.
- **App nativa de Android** (nuestra): baja del servidor las plantillas cifradas de los empleados de su tienda, compara **dentro de la tablet** con el SDK del lector (`ZKFingerService.identify`) y avisa al servidor quién es. La clave de cifrado nunca sale del servidor.
- El puesto web actual se reutiliza: la app responde en `127.0.0.1:8099` con el mismo contrato que ya usa `src/lib/reader.ts` (`/health`, `/enroll`, `/identify`).
- Complementos pensados: PIN personal de 4 dígitos como alternativa a la huella, y una foto pequeña en cada marca (evidencia, no reconocimiento facial) que revisa la administradora. Reconocimiento facial: solo más adelante, con consentimiento escrito y prueba de vida.

## Lector candidato: ZKTeco ZK9500
- SDK oficial `ZKFinger SDK for Android` V2.1.24 (descargado por el dueño con cuenta de miembro; no está en el repo). Trae `.jar`, librerías nativas `arm64-v8a` y `armeabi-v7a`, un demo con código fuente y documentación en PDF. Su `readme`: el Android debe soportar OTG; lectores LiveID 20R y ZK9500.
- Del código del demo: `ZKFingerService.identify(plantilla, bufids, 70, 1)` compara 1:N en el dispositivo (umbral 70), `merge` une 3 capturas en una plantilla, `save(plantilla, id)` carga plantillas desde afuera, `verify`, `del`, `clear`. minSdk 16.
- **Riesgo abierto:** `libzkfinger10.so` tiene un «mecanismo de vinculación de licencia» (changelog 2.1.23). No se sabe si rechaza lectores no originales. Solo se confirma probando.
- Precio visto en Mercado Libre Colombia: $165.734 (envío internacional desde China, 18/dic–4/ene, vendedor con 1 venta, devolución gratis 30 días; 62 opciones desde $145.181). Preferible un vendedor dentro de Colombia con ZKTeco original.
- Descartados: DigitalPersona U.are.U 4500 (SDK Android solo hasta Android 8, sin SDK incluido). Otros a vigilar: SecuGen Hamster Pro 20 (SDK gratuito con Android, sin distribuidor colombiano visto), Futronic FS80H.

## Tablet
- Prueba: la Galaxy Tab S6 Lite que ya tiene el dueño (10,4"). Comprobar: modelo y versión de Android, OTG (con una memoria USB), modo desarrollador.
- Para producción: decidir el tamaño después de probar. Galaxy Tab A9 de 8,7" a $589.900 (tienda oficial en Mercado Libre) es válida; la A9+ ya casi no se consigue en Colombia, su sucesora es la A11+ (11", ej. $775.900 en Falabella, 256 GB/8 GB). Criterios: USB-C con modo host, ARM64, Android reciente, poder limitar la carga al 80–85 %, garantía local, cámara frontal decente si habrá foto.
- Cargar y usar el lector a la vez: concentrador USB-C con «PD pass-through» y puerto USB-A. Hay que probar que esa tablet lo soporte.

## Prueba cuando llegue el lector
1. Compilar el demo del SDK desde el código fuente en Android Studio (no instalar el `.apk` ya hecho) e instalarlo en la tablet.
2. Que la tablet detecte el lector y pida el permiso USB.
3. Registrar dos dedos (tres capturas) e identificarlos.
4. Ver si la licencia lo rechaza.
5. Si todo va bien: app nativa (plantillas desde el servidor, identificar, abrir el puesto web), PIN y foto por marca.

## Costos (por tienda, orientativos)
Tablet A9 ~$590.000 + ZK9500 ~$166.000 + concentrador (sin precio verificado) ≈ $750.000–800.000. El reloj biométrico independiente (MB10, ~$550.000, ver `lector-huellas-compra.md`) cuesta menos pero solo marca entrada y salida: no cubre dinero, gastos, almuerzo ni la verificación de la administradora, y obliga a tener además una pantalla.

## Modo provisional (vigente desde 2026-12-13)
Sin autonomía de los empleados: **Verónica toma la asistencia y hace el control desde el cuaderno de la app** (`/[tienda]/dashboard/nomina/dia`), en lugar de su cuaderno de papel. `EMPLOYEE_SELF_SERVICE = false` en `src/utils/payroll.ts` apaga el puesto de empleados (botones ocultos y `/api/kiosk` responde 403); se vuelve a encender con `true` cuando exista la estación. Ella registra empleados nuevos (activos al momento, con el sueldo base de su turno), llegada (hora y dinero), gastos, almuerzo (salida y regreso con su conteo), fin de turno (con su conteo) y «No vino»; justificar faltas, descansos y bonos siguen siendo del administrador de la app.

## Para la sesión del lector de huellas (2026-12-22)
- Se sube a main todo el trabajo de recepción de mercancía y facturas antes de empezar el lector. Detalle en `docs/plan-recepcion-mercancia.md`.
- `/[tienda]/recepcion` (empleado del depósito) hoy se identifica con la cédula (`employees.doc_number`, `src/lib/reception.ts` `receptionEmployee`, `POST /api/reception`). Si la estación de huellas llega a esa tienda, la huella puede reemplazar a la cédula devolviendo el mismo `employees` (`{id, name}`); el resto del flujo no cambia.
- El día de nómina sigue en modo provisional (`EMPLOYEE_SELF_SERVICE = false`): Verónica toma la asistencia. La huella solo se enciende cuando se decida activar el puesto de los empleados.

## Resultado de la prueba del lector (2026-12-22)
- El ZK9500 llegó. Probado en un Samsung Galaxy S24 Ultra (Android 14) con el demo del SDK V2.1.24 compilado desde el código fuente: el teléfono lo detecta (vendor 0x1B55, product 0x0124), la app abre el lector, captura la imagen, registra (3 capturas) e identifica 1:N dos dedos sin errores. **La vinculación de licencia NO lo rechazó** (riesgo cerrado). Falta probar en la Galaxy Tab S6 Lite.
- El SDK vive en `estacion-android/zkfinger-sdk/` (ignorado por git, propiedad de ZKTeco). Para compilar el demo hubo que modernizarlo: Gradle 8.9, AGP 8.5.2, `mavenCentral()`, `compileSdk 34`, `namespace`, `exported` y `org.gradle.java.home` apuntando al JDK 22 (el JBR de Android Studio es el 25, incompatible con Gradle 8.x). Depuración inalámbrica para dejar libre el USB-C.
- Pendiente: app nativa (plantillas desde el servidor, identificar en el aparato, contrato `127.0.0.1:8099`), probar tablet + concentrador con carga, PIN y foto.

## App nativa `estacion-android/` (2026-12-22)
- Escrita en Kotlin (WebView + servidor local NanoHTTPD en `127.0.0.1:8099` + SDK ZKFinger). Detalle de compilación en `estacion-android/README.md`. Tienda y dirección son opciones de compilación (`-Pbranch=`, `-PappOrigin=`).
- **Probado en el S24 Ultra (sin la página):** `/health` → `true`, `/enroll` devuelve una plantilla, `/identify` reconoce el mismo dedo (`{id}`) y rechaza otro (`nomatch`). La comparación usa `ZKFingerService.verify` (umbral 70) contra las plantillas que manda la página: nada se guarda en el aparato.
- Trampas encontradas: tras varios intentos fallidos el lector quedó en mal estado y solo abrió al reenchufarlo (la app ahora lo reinicia una vez con `openAndReboot`, como el demo); un reinstalar puede chocar con el puerto 8099 (hay reintento); las `.so` se empaquetan extraídas (`useLegacyPackaging`). El lector solo captura un dedo NUEVO: si ya está apoyado al pedir la lectura, da `timeout`.
- Pendiente: probar con la página real (requiere `EMPLOYEE_SELF_SERVICE = true` y una clave de puesto autorizada, hoy bloqueado a propósito), probar en la Galaxy Tab S6 Lite con la app nueva, arranque automático al reiniciar, modo quiosco con bloqueo, y adaptar `/asistencia` para tablet táctil.

## Pantalla del lector y pruebas (2026-12-22)
- Decisión del dueño: la tablet es solo para identificarse con el dedo (opción a); el dinero, almuerzo, gastos y la salida siguen siendo de Verónica desde el cuaderno. Falta decidir cómo marca la llegada el empleado sin dinero (hoy la página pide el dinero al llegar): ver arriba.
- `src/utils/finger-flow.ts` (+ test): el ciclo del lector, puro. Estados `starting | no-reader | offline | no-prints | waiting | nomatch`; lee las plantillas una vez por minuto (antes, una lectura de Firestore por intento); textos en `fingerText`.
- `src/components/attendance/FingerPad.tsx`: lo dibuja; la página `/asistencia/[branch]` lo usa en lugar del efecto anterior.
- `scripts/mock-reader.ts`: lector simulado con el mismo contrato (`npx tsx scripts/mock-reader.ts`, panel en `http://127.0.0.1:8099` para «poner dedos» y desconectarlo). Vista de prueba solo en desarrollo: `/dev/lector` (gente inventada, sin llamadas al servidor).
- Pruebas: `src/utils/finger-flow.test.ts` (11) y `src/utils/reader-contract.test.ts` (7, el cliente `src/lib/reader.ts` contra el simulado); en Android `ServerTest` (13). Las pruebas de Android encontraron un fallo real: `/identify` con el lector apagado respondía 400 por no leer el cuerpo.
