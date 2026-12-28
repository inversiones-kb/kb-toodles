# Recepción de mercancía: notas para las guías

Borrador de trabajo. Con esto haremos dos guías: **empleados** y **administradora**. Se actualiza mientras probamos (desde 2026-12-24; probado con pedidos de prueba hasta 2026-12-27). Las capturas y el texto final se deciden después.

## Estados del pedido (cada tienda va por separado)

En camino → En el depósito → Contado → Rectificado → Cargado en ADN

## Guía del empleado (teléfono, `/[tienda]/recepcion`)

1. Entra con su cédula (debe estar registrado como empleado de esa tienda).
2. Ve los pedidos en camino.
3. Cuando llega la mercancía: toca el pedido, revisa la lista y toca **"Sí, ya llegó"**. No hace falta contar en ese momento.
4. Para contar: **"Contar este pedido"**.
5. Por cada producto:
   - Toca el cuadro de la foto y toma la foto de una muestra.
   - Escribe la cantidad **en unidades sueltas** (una docena = 12).
   - La tarjeta se marca en verde cuando tiene cantidad y foto.
6. Para cambiar una foto: tócala, y luego **"Cambiar foto"**.
7. La pestaña **"Faltan"** muestra solo lo pendiente.
8. Todo se guarda solo. El ícono de nube arriba indica si está guardado o si no hay conexión.
9. Al final: **"Terminar conteo"**. Desde ese momento **ya no se puede cambiar**.
10. Si se equivocó y ya terminó: avisar a la administradora.
11. Si aparece **"Volver a contar"**: contar solo ese producto y terminar de nuevo.
12. Si aparece **"Repetir foto"**: tocar la foto y tomar otra.
13. Si aparece **"Separar muestra"**: apartar ese producto para la administradora.
14. Si llegó algo que no está en la lista: **"Hay un producto que no está aquí"** (foto, unidades y el nombre si lo sabe). Cuando la administradora lo resuelve, ve el código para etiquetarlo.
15. Los productos marcados salen con **borde ámbar** (también las notas de la admin). La pestaña **"Revisar"** muestra solo esos.

El empleado no ve la cantidad pedida: el conteo es a ciegas.

## Guía de la administradora: la lista de pedidos

- **Por hacer** (lo que espera por ella), **En camino**, **Borradores**. Los terminados están en ⋯ → **Historial**.
- **Nuevo pedido** → **Armar pedido** (desde el inventario) o **Desde factura de La Fría / Colón** (primero se eligen las fotos).

## Guía: pedido desde la factura del proveedor

1. Tomar la foto (o subir foto o PDF) y **Leer factura**. Puede tener varias páginas. El servidor de la tienda debe estar encendido para las sugerencias.
2. Cada fila sale como una tarjeta: nombre del papel, cantidad y **costo por unidad** grande (y el de la docena al lado).
   - **Verde:** ya lo había confirmado con ese proveedor, o lo eligió ella.
   - **Ámbar "Sugeridos":** hasta 3 opciones; tocar la correcta. Si el texto sirve para varios productos, también pregunta.
   - **Ámbar "Sí, es este":** lo encontró el buscador; confirmar o **Es otro**.
   - **Gris:** **Elegir producto** (buscar, o crear código nuevo).
   - El buscador avisa en ámbar si un producto **se vende por menos del costo**.
3. **Naranja "El costo no cuadra":** el precio del papel no da el total de la fila. Elegir "del papel", "del total" u **Otro costo**. No deja crear el pedido sin responder.
4. Arriba, la barra **3/6** dice cuántos faltan. Con todo listo, el botón se pone verde.
5. **Crear pedido**: pasa a "En camino" y la tienda lo cuenta cuando llegue.
6. Factura de la otra tienda: dentro del pedido, pestaña de esa tienda → **Agregar factura**.
7. **Factura leída** vuelve a mostrar la foto y lo que se leyó.

## Guía: "otros nombres" (cómo llama cada quien a un producto)

- Se aprenden solos al confirmar una fila de factura ("moñas" → COLA CABELLO).
- A mano: Inventario → **+ Otro nombre** (un producto), o Grupos → **Otros nombres del grupo**.
- Sirven en el buscador, en el chat y en las sugerencias. Son por tienda. Se quitan con la ✕.

## Guía de la administradora: revisar el pedido (`/[tienda]/dashboard/pedidos/[id]`)

1. Si nadie avisó la llegada, puede tocar **"Ya llegó (avisar yo)"**.
2. En "En el depósito" ve quién está contando y cuántos productos lleva.
3. En "Contado", arriba salen los que necesitan atención (diferencia, nota o reconteo):
   - Comparar "Pedimos", "Contaron" y la foto.
   - Si dudan del conteo: menú ⋯ → **"Contar de nuevo"**.
   - Si la foto no sirve: menú ⋯ → **"Repetir foto"** (la cantidad queda bloqueada).
   - Si quiere ver el producto en la mano (tela, tamaño): **"Ver la muestra"**; el empleado ve "Separar" y lo aparta. Cuando lo vea: **"Ya la vi"**.
   - Si el conteo es correcto: escribir la **"Cantidad correcta"**. Se puede **"Agregar nota"** (llegó roto, cambió la referencia).
   - En cada producto se ven **código, costo y precio**. Tocar para corregir. Lo que falta sale en ámbar: **"Sin código"** (buscar en el inventario o **"Es un producto nuevo"**, que reserva un código), **"Falta costo"**, **"Falta precio"**. Se puede terminar la revisión sin ellos; para **cargar en ADN** hacen falta todos.
4. Los que coinciden se marcan de una vez con **"Marcar correctos"**.
5. Tocar **"Terminar revisión"**.
6. En "Rectificado": lista de códigos y cantidades, con **"Copiar lista"**.
7. Cargar en ADN (a mano, la app no escribe ahí). La app **lee las notas de recepción de ADN** y, cuando cubren todos los productos con sus cantidades, marca **"Cargado en ADN"** sola. Mientras falte algo dice qué falta (**"Revisar otra vez"** vuelve a mirar). **"Marcar a mano"** es para casos raros: cargado con otro código, o una nota hecha antes de enviar el pedido.
8. Los dos últimos pasos se pueden deshacer desde el menú ⋯ de la tienda.

## Por confirmar en la prueba

- [ ] Pedir reconteo abre solo ese producto al empleado.
- [ ] Terminar revisión y lista para ADN.
- [ ] Que se marque solo al cargar la nota en ADN; marcar a mano y deshacer.

## Productos que encontró el empleado

"Encontrado en el depósito": **Es uno del pedido** (se suma a ese), **Es otro producto** (elegir o crear código, que el empleado necesita para etiquetar) o **Quitar, fue un error**. No se puede terminar la revisión sin resolverlos.

## Para conversar

- Cómo entregar las guías (dentro de la app, impresas, o ambas).
- Qué hace el empleado si algo llega roto.
- Empleado que cuenta en cajas: hoy solo escribe unidades sueltas.

- Foto repetida: en la pantalla de la administradora la foto nueva sale con borde verde y "Llegó la foto nueva" hasta que abre la foto en grande o marca el producto como revisado.

- Muestras (un solo viaje por pedido): la administradora marca "Ver la muestra" en los productos y al final toca "Pedir las N muestras". El empleado ve la pestaña "Muestras" y las lleva a donde ella esté; no toca nada. Ella toca "Ya la vi" en cada una (al terminar la revisión se quitan solas). Si pide otra después, la app avisa que es un segundo viaje.

- Revisión (administradora): una sola lista en el orden del pedido; ningún producto cambia de sitio. **"Solo diferencias"** filtra (lo que ya estaba a la vista no desaparece hasta tocar "Ver todos"). Cada producto muestra "Pedimos" y "Llegó" (sale con lo contado; se puede corregir). El botón redondo con el chulito marca el producto como revisado y la tarjeta se encoge; al tocarla se abre.
