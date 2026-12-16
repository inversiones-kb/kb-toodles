# Plan: permisos por módulo (la lista de permisos manda, el rol desaparece)

Decidido con el dueño el 2026-12-15. **No se ha tocado código.** Se hace en una sesión limpia, con las dos tiendas cerradas, probando antes en emuladores.

## 1. Por qué

Hoy la autoridad es el **rol** del usuario (`users.role` + `users.extra_roles`): CASHIER, STORE_ADMIN, ADMIN. Cada necesidad nueva obliga a un rol nuevo o a un caso especial: Verónica es cajera con un rol extra de administradora de tienda. No se puede decir "esta empleada ve los pedidos pero no la nómina".

Objetivo: control **granular por módulo**. Cada usuario tiene una lista de permisos y **eso es lo único que decide**. El rol pasa a ser una plantilla que solo sirve para llenar la lista al crear un usuario.

Decisiones del dueño:
- El permiso es **por tienda**: el usuario pertenece a una tienda (`branch`) y sus módulos valen en ella. Nadie administra dos tiendas, salvo el admin del dueño, que ve todo (`all_branches`).
- El rol **se puede eliminar** (ver sección 8): al final no queda ni `role` ni `extra_roles` como autoridad.
- La migración se hace con calma, con la tienda cerrada.

## 2. Dónde se usan hoy los roles (inventario, 2026-12-15)

| Capa | Dónde | Cómo decide hoy |
|---|---|---|
| Reglas de Firestore | `firestore.rules` | `isAdmin()` y `isCashier()` leen **solo `users.role`** (no leen `extra_roles`). Colecciones: users, employees, providers, notes, register_balances, expenses, mobile_payments |
| Servidor, solo admin | 24 rutas con `adminUidOf` / `isAdminRequest` / `isAdminToken`: assistant (5), inventory (3), memory, orders (4), product-families (2), product-links, push, stock-overrides, suggestions, today, payroll (employees, fingerprints, kiosk, quincena) y `user.actions.ts` | Exige `role === "ADMIN"` |
| Servidor, personal de nómina | 5 rutas con `payrollStaffOf`: payroll day, employee, employee/user, events, sheet; más `lib/payroll-kiosk.ts` | ADMIN o STORE_ADMIN (rol o extra), y `mayUseBranch` |
| Servidor, cualquier usuario | `checkout.actions.ts` (`isUserToken`) | Cualquiera con sesión |
| Cliente | `RoleGuard` en `dashboard/layout.tsx` (ADMIN, STORE_ADMIN) y `cajero/layout.tsx` (CASHIER); `Navbar.tsx` + `data/navbarData.ts` (`storeAdminNavbar`); `LoginForm.tsx` y `app/page.tsx` (a dónde ir tras entrar); `AuthProvider.tsx` | Según `rolesOf(user)` |
| Formularios | `UserForm.tsx`, `usuarios/page.tsx`, `cuadre-de-cajas/crear`, `hoy/page.tsx` | Rol visible y editable |
| Datos | `users.role`, `users.extra_roles`; `employees.role` (etiqueta, **otra cosa**, ver sección 8); `register_balances.user_snapshot.role` (historia) | |
| Otros | `/api/login-users` muestra a los ADMIN en todas las tiendas | |

Usuarios hoy: 23 ligados a un empleado, más el admin del dueño.

## 3. Modelo

### 3.1 Datos del usuario (`users/{uid}`)
```
permissions:  string[]   // claves del catálogo. Es la única autoridad.
branch:       string     // su tienda. Los módulos valen aquí.
all_branches: boolean    // true solo para el admin del dueño: vale en las dos tiendas.
```
`is_active` y `is_deleted` siguen igual y siguen mandando sobre todo lo demás.
Se retiran al final: `role`, `extra_roles`. No se guarda ninguna etiqueta de plantilla.

### 3.2 Catálogo (un solo archivo: `src/types/permissions.ts`)
Cada módulo: clave, nombre, grupo, descripción, rutas y APIs que protege. **Borrador, se confirma en la sesión:**

| Clave | Nombre | Hoy equivale a | Pantallas / APIs |
|---|---|---|---|
| `register` | Cobrar en caja | CASHIER | `/cajero/*`, escribir turnos, gastos y pagos móviles propios |
| `cash_review` | Cuadre de cajas | ADMIN | `dashboard/cuadre-de-cajas` (revisar y corregir cierres de todos) |
| `payroll_day` | Hoja del día (asistencia de su tienda) | STORE_ADMIN | `nomina/dia`; day, sheet, events, employee, employee/user |
| `payroll` | Sueldos y quincenas | ADMIN | `nomina`, `nomina/quincena`; employees, quincena, fingerprints, kiosk, sacar de la nómina |
| `employees` | Empleados | ADMIN | `dashboard/empleados`; lectura y escritura de `employees` |
| `users` | Usuarios y permisos | ADMIN | `dashboard/usuarios`; `user.actions.ts`; escribir `users` |
| `orders` | Pedidos | ADMIN | `dashboard/pedidos`; orders, in-transit, receipts |
| `inventory` | Inventario | ADMIN | `inventario`, `minimos`, `por-pedir`, `auditorias-inventario`; inventory, stock-overrides, suggestions |
| `products` | Grupos y relaciones | ADMIN | `grupos`, `relaciones`; product-families, product-links |
| `suppliers` | Proveedores, deudas y notas | ADMIN | `proveedores`, `deudas`, `notas` |
| `assistant` | Asistente y portada | ADMIN | `hoy`; assistant, today, memory, push |

Reglas del catálogo:
- Un módulo **nuevo** es una línea en el catálogo y una comprobación en su pantalla y su API.
- Si un módulo necesita separar "solo ver" de "editar", se parte en dos claves (`orders` y `orders_edit`). No se agregan niveles ahora.
- `users` se da **solo al dueño**: quien puede cambiar permisos puede darse cualquiera.

### 3.3 Plantillas (viven en el código, no en la base de datos)
```
Cajero:                  [register]
Administrador de tienda: [payroll_day]
Administrador (dueño):   todos + all_branches
```
Crear un usuario con una plantilla copia la lista; después se marcan o desmarcan casillas. Cambiar una plantilla en el código **no** toca a los usuarios que ya existen. Verónica queda como `[register, payroll_day]`, sin caso especial.

### 3.4 Una sola función en el cliente y en el servidor
`can(user, "orders")` (mismo código en los dos lados) y `homeFor(user)`: a dónde llevarlo tras entrar (`register` va a `/cajero`; solo `payroll_day` va a la hoja del día; si tiene módulos del panel va a su portada). Reemplaza la lógica repartida en `LoginForm`, `app/page.tsx` y `RoleGuard`.

## 4. Las tres capas

### 4.1 Reglas de Firestore (la parte delicada)
Las reglas no pueden usar el código: solo leen datos del usuario. Por eso `permissions` se guarda **ya calculada** en `users/{uid}`.
```
function has(p) {
  return signedIn() && me().is_active == true && me().is_deleted == false
         && p in me().get('permissions', []);
}
```
- `isAdmin()` desaparece. Cada colección pide su módulo: users → `has('users')`, employees → `has('employees')`, providers y notes → `has('suppliers')`, register_balances / expenses / mobile_payments → `has('register')` para lo propio y `has('cash_review')` para todo.
- `me().get('permissions', [])` evita el error de las reglas cuando el campo no existe.
- Alcance por tienda: hoy las reglas no filtran por tienda, solo por dueño del turno. Se mantiene así; la tienda se exige en el servidor.
- Las reglas se **publican a mano** en la consola. Antes se prueban con `scripts/rules-test.ts` contra los emuladores, ampliado con un caso por módulo (permitido y denegado).

### 4.2 Servidor
`requirePermission(request, "payroll", { branch })` devuelve el usuario o `null`:
- sesión válida, usuario activo y no eliminado;
- `permissions` incluye el módulo;
- si la ruta recibe una tienda: `all_branches` o `user.branch === branch` (hoy `mayUseBranch`).

Reemplaza `adminUidOf`, `isAdminRequest`, `isAdminToken`, `payrollStaffOf` y `userOf`. La tabla de la sección 2 se convierte en la lista de comprobación: **ninguna ruta puede quedar sin su permiso**. Las rutas sin tienda (assistant, memory, today) exigen el módulo y además `all_branches`.

### 4.3 Cliente
- `PermissionGuard allow="orders"` reemplaza `RoleGuard`, y se pone **en cada página**, no solo en los dos layouts (hoy `dashboard/layout.tsx` deja pasar a quien tenga cualquier rol del panel).
- El menú se arma con un campo `permission` en cada entrada de `navbarData.ts`; `storeAdminNavbar` desaparece.
- Los permisos se leen en vivo del documento del usuario, pero `AuthProvider` hidrata al entrar: un cambio de permisos se ve al recargar. Aceptable; se documenta.

## 5. Migración (sesión limpia, tiendas cerradas)

**Antes de empezar**
- Ningún turno de caja abierto en ninguna tienda; ADN no se toca.
- Respaldo en JSON de `users` y `employees`, y una etiqueta de git.
- Texto actual de `firestore.rules` guardado en `docs/` para poder volver atrás.
- Emuladores corriendo.

**Pasos, en orden, verificando cada uno**
1. **Catálogo y funciones.** Crear `permissions.ts`, `can`, `homeFor`, `requirePermission`. Sin cambios visibles.
2. **Rellenar los usuarios.** Script que calcula `permissions` y `all_branches` desde `role` y `extra_roles`, con simulación primero: se muestra la lista usuario por usuario y se revisa antes de escribir.
3. **Reglas en doble modo.** Aceptan el rol viejo **o** el permiso nuevo. Se prueban en el emulador y se publican a mano. Aquí nadie pierde acceso.
4. **Servidor.** Pasar las 29 rutas (24 de solo admin y 5 de nómina) a `requirePermission`, módulo por módulo, con prueba en cada una.
5. **Cliente.** `PermissionGuard`, menú, `LoginForm`, `app/page.tsx`.
6. **Pantalla de Usuarios.** Casillas por grupo, selector de plantilla y solo el dueño puede editar. `cashier-user.ts` y `createUserAction` crean con `[register]`. Las fichas de Empleados siguen su camino.
7. **Matriz de pruebas** (emulador y luego producción, en las dos tiendas): el dueño; Verónica; una cajera; un usuario solo con `payroll_day`; un usuario con `orders` sin `payroll` (el caso que motivó el plan); un usuario inactivo; un usuario sin permisos.
8. **Quitar el rol.** Dejar de escribir `role` y `extra_roles`, sacarlos de las reglas y los tipos. Los campos viejos se borran de los documentos solo cuando el dueño lo pida, tras una semana estable.

**Marcha atrás.** Hasta el paso 7 las reglas aceptan el rol viejo, así que volver atrás es revertir el código. Después del paso 8 hay que restaurar el respaldo de usuarios y el texto de reglas guardado.

## 6. Riesgos

- **Quedarse sin acceso a caja a mitad del día.** Mitigación: sesión con tienda cerrada, reglas en doble modo, pruebas en emulador antes de publicar.
- **Ruta olvidada sin permiso.** Mitigación: la tabla de la sección 2 como lista; una prueba que recorra las rutas con un usuario sin permisos y exija 401 o 403 en todas.
- **Que alguien se dé permisos.** Mitigación: solo `users` escribe `users`, y solo el dueño lo tiene.
- **Reglas más costosas.** Cada evaluación ya lee el documento del usuario; ahora busca en una lista corta. Sin cambio relevante.
- **Historia de turnos.** `register_balances.user_snapshot.role` se conserva tal cual. No se reescribe.
- **Etiqueta del empleado.** `employees.role` sigue siendo una etiqueta informativa (decisión del dueño). No se sincroniza más allá de poner "Cajero" al crear un usuario con `register`.

## 7. Decisiones abiertas para la sesión
1. Catálogo definitivo: ¿`products` y `suppliers` así de agrupados, o más finos?
2. ¿`orders` se separa en ver y editar desde el principio, o se espera a necesitarlo?
3. ~~¿Se conserva `template`?~~ **Decidido (2026-12-15): no.** No se guarda ninguna etiqueta en el usuario; se calcula de los permisos al mostrarla ("Cajero" si solo tiene caja; si no, algo como "Caja + hoja del día"), así nunca queda desactualizada.
4. ¿Qué módulos quedan atados a `all_branches` aunque la ruta no reciba tienda (asistente, memoria, portada)?
5. ¿Los usuarios con solo `register` o `payroll_day` ven algo del panel? Hoy un administrador de tienda ve únicamente la hoja del día.

## 8. ¿Se puede eliminar el rol? Sí
- Como **autoridad**: se elimina por completo. El rol hace tres cosas hoy: dar permisos (lo reemplaza la lista), decidir a dónde ir tras entrar (lo reemplaza `homeFor`) y mostrar una etiqueta (se calcula de la lista al mostrarla; no se guarda).
- **No se toca** `employees.role`: es otra cosa, la etiqueta del empleado en el local.
- **No se reescribe** la historia: `user_snapshot.role` queda como está; el campo pasa a opcional en la validación.
- Se borra del todo solo después del paso 8, con una semana estable.

## 9. Hecho cuando
- Cada módulo se puede dar o quitar por usuario desde Usuarios y se nota en pantalla, en el menú, en el servidor y en las reglas.
- Un usuario con `orders` y sin `payroll` ve pedidos, no ve nómina, y el servidor y las reglas rechazan lo que no le toca.
- Los 23 usuarios actuales conservan exactamente lo que podían hacer.
- `role` y `extra_roles` ya no se leen en ningún sitio.
- `scripts/rules-test.ts` pasa completo con casos por módulo.
