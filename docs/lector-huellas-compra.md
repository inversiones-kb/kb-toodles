# Reloj de huellas para la asistencia: qué pedir y cómo verificarlo

Estado (2026-12-12): la app ya guarda huellas cifradas y tiene el contrato para un lector USB local (ver `plan-nomina.md`, "Contrato del lector"). Se está evaluando comprar un **reloj biométrico independiente** que envíe las marcas a la app (protocolo ADMS/PUSH de ZKTeco). Primero se probará en una sola tienda.

## No pueden faltar
1. **ADMS / PUSH hacia un servidor propio**, con menú para escribir dirección (o dominio) y puerto. Que no dependa de una nube del fabricante (el SenseFP M1 solo funciona con BioTime Cloud: descartado).
2. **WiFi incluido** en la unidad (no "opcional" ni "según versión"); 2,4 GHz basta. Si no lo trae: adaptador WiFi a Ethernet en modo cliente/bridge con puerto RJ45 (no un adaptador USB de PC).
3. **Lector de huella** (no solo rostro), mejor óptico.
4. **ID de usuario de 9 dígitos o más** (las cédulas son de 8; se usa la cédula como ID).
5. **Guarda las marcas si se cae la red** y las envía al volver.
6. **Fuente de poder incluida** (12 V 1,5 A en MB10/MB160; el anuncio del MB160ID dice que no la incluye).
7. **Garantía y devolución** (30 días gratis en Mercado Libre con vendedores MercadoLíder).

## Deseables
Ajuste de hora y zona horaria; 500 huellas o más; manual del modelo exacto; batería de respaldo (opcional).

## Mensaje para las tiendas
> Hola, busco un reloj biométrico de huella para control de asistencia. Necesito confirmar por escrito, antes de comprar, que el modelo [nombre] cumple:
> 1. Tiene configuración ADMS (servidor en la nube) para enviar las marcas por HTTP a un servidor propio, con dirección o dominio y puerto.
> 2. Trae WiFi integrado (2,4 GHz) en la unidad que me venden.
> 3. Lee huella digital.
> 4. Acepta ID de usuario de al menos 9 dígitos.
> 5. Guarda las marcas si se cae la red y las envía al volver.
> 6. Incluye fuente de poder.
> 7. ¿Qué garantía y política de devolución tiene?
> ¿Me pueden enviar la ficha técnica del modelo exacto? Gracias.

Si la tienda sabe de tecnología: ¿funciona con un servidor propio sin software ni licencias de ZKTeco? ¿Qué versión de protocolo PUSH tiene?

## Al recibirlo (dentro del plazo de devolución)
1. Menú **Comunicación**: debe existir **ADMS**.
2. Debe existir **WiFi** y conectar a la red de la tienda.
3. Registrar a una persona con su cédula y comprobar que reconoce la huella.
4. Con la ruta de la app lista, hacer una marca de prueba; si no llega, devolverlo.

## Modelos revisados
| Modelo | Envío a servidor propio | Huella | WiFi | Nota |
|---|---|---|---|---|
| SenseFP M1 | No (solo BioTime Cloud) | Sí | Sí | Descartado |
| K40 | Sin confirmar | Sí | No (cable) | Ficha: TCP/IP, ID 9 dígitos |
| MB10 / MB10-VL | **Sí, ADMS en el manual** (menú Comunicación → ADMS) | Sí | No (cable) | ~550.000 COP, trae fuente (foto de comprador); vendedor visto con 1 venta |
| MB160ID | Anunciado con ADMS (Cyberpuerta), sin manual | Sí | No (cable) | ~729.900 COP, sin fuente; CAMCRON SEGURIDAD MercadoLíder +500 ventas, 2 en stock |
| M2F PRO-LR | Sin confirmar | Sí (más rostro) | Opcional | Falta el manual |
| Hikvision DS-K1T320MFX | HTTP Listening (foros); ISUP exige servidor aparte | Por confirmar | No (cable) | Documentación cerrada |

Cómo funcionaría: el reloj manda cada marca (cédula y hora) por HTTP a una ruta de la app protegida con un secreto en la dirección y el número de serie del reloj. El puesto `/asistencia` detecta quién marcó y abre su menú (dinero de llegada, gastos, salida). La cédula queda como respaldo.
