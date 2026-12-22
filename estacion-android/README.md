# Estación de asistencia (app Android)

WebView a pantalla completa con `/<tienda>/asistencia` + servidor local `127.0.0.1:8099` (`/health`, `/enroll`, `/identify`, contrato de `src/lib/reader.ts`) que usa el SDK de ZKTeco para el lector ZK9500. Plan: `docs/plan-estacion-asistencia.md`.

- SDK de ZKTeco (privado, fuera de git): carpeta `zkfinger-sdk/` con su `libs/` (jars y `.so`).
- Compilar: `./gradlew :app:assembleDebug -Pbranch=la-fria` (o `colon`; `-PappOrigin=https://...` para otra dirección). Necesita JDK 22 (ver `gradle.properties`).
- Instalar: Android Studio (Run) con depuración inalámbrica, o `adb install -r app/build/outputs/apk/debug/app-debug.apk`.
- Probar el servidor sin la página: `adb forward tcp:18099 tcp:8099 && curl localhost:18099/health`.
- Pruebas de la app (en el Mac, sin teléfono): `./gradlew :app:testDebugUnitTest` (servidor local contra un lector falso: formato, CORS, errores, timeouts).
- Después de REINSTALAR la app hay que aceptar de nuevo el permiso USB (o reenchufar el lector).
- Sin hacer todavía: arranque automático al reiniciar, modo quiosco con bloqueo (`startLockTask`), PIN y foto por marca.

## Clave del puesto
`-PkioskKey=<clave>` (de `npx tsx --env-file=.env.local scripts/kiosk-key.ts <tienda>`) queda dentro del APK y la app la deja en `localStorage.kiosk_key` al abrir la página. Sin ella `/api/kiosk` responde 401/403. Ejemplo: `./gradlew :app:assembleDebug -Pbranch=la-fria "-PkioskKey=$(cat archivo-con-la-clave)"`.
