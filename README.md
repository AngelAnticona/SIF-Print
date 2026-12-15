# SIF-Print — Sistema de Gestión y Facturación para Imprenta

Aplicación web para una imprenta. Este repositorio contiene el **Sprint 1** (productos, clientes, usuarios, sesión, roles y permisos), el **Sprint 2** (ventas, cálculo del total con IGV incluido, inventario, ingreso de stock, método de pago y edición de productos), el **Sprint 3** (boletas y facturas electrónicas emitidas con **APISUNAT en su ambiente de pruebas** y la revisión de su validación), el **Sprint 4** (consulta y descarga de comprobantes, historial de ventas, anulación de comprobantes en el ambiente de pruebas de APISUNAT y auditoría de operaciones) y las **mejoras operativas y de empaquetado** (detalles adicionales auditables en ventas, constancia de pedido imprimible, sincronización de correlativos con APISUNAT e instalador de Windows de un clic).

## Descarga directa del instalador (Windows)

Si deseas probar la aplicación sin instalar Node.js ni usar comandos, descarga el instalador directamente desde este repositorio:

- **Ruta en el repositorio:** [`entregable/SIF-Print-Instalador.exe`](entregable/SIF-Print-Instalador.exe) (y guía rápida en [`entregable/LEEME.txt`](entregable/LEEME.txt)).
- **Enlace en GitHub:** <https://github.com/AngelAnticona/SIF-Print/blob/main/entregable/SIF-Print-Instalador.exe>

### Pasos para instalar y probar

1. En GitHub, entra a la carpeta `entregable/` y abre `SIF-Print-Instalador.exe`, luego haz clic en **Download raw file** (ícono de descarga).
2. Haz doble clic sobre `SIF-Print-Instalador.exe`. *(Si Windows muestra «Windows protegió su PC», pulsa **Más información → Ejecutar de todas formas**).*
3. Haz clic en **Instalar** (no requiere permisos de administrador; instala en `%LOCALAPPDATA%\Programs\SIF-Print` y guarda datos y respaldos en `%LOCALAPPDATA%\SIF-Print`).
4. Al finalizar se abrirá automáticamente **SIF-Print** (y quedará un ícono en el **Escritorio**). Inicia sesión con:
   - **Administrador:** `admin@sifprint.test` / `Admin123!`
   - **Vendedor:** `vendedor@sifprint.test` / `Vendedor123!`

### Sprint 1

| Historia | Descripción | Dónde se usa |
| --- | --- | --- |
| HU001 | Registrar producto (el sistema asigna el SKU) | `/productos/nuevo` |
| HU002 | Buscar producto mediante SKU | Buscador de `/productos` |
| HU003 | Registrar cliente (DNI o RUC) | `/clientes/nuevo` |
| HU0016 | Registrar nuevo usuario del sistema | `/usuarios/nuevo` |
| HU0017 | Iniciar sesión | `/login` |
| HU0018 | Cerrar sesión y expiración por inactividad | Botón «Cerrar sesión» |
| HU0019 | Asignar roles y permisos | `/usuarios` → «Editar» |

Además hay dos listados de consulta: **Productos** (`/productos`, con búsqueda por SKU o nombre) y **Clientes** (`/clientes`, con filtro por nombre, DNI o RUC).

### Sprint 2

| Historia | Descripción | Dónde se usa |
| --- | --- | --- |
| HU004 | Registrar venta (productos por SKU, cliente, cantidades) | `/ventas` |
| HU005 | Calcular total de venta (precios con IGV incluido) | Resumen de `/ventas` |
| HU009 | Actualizar inventario (descuento automático, stock bajo, movimientos) | `/inventario` |
| HU0012 | Registrar método de pago | `/ventas` |
| HU0014 | Actualizar datos del producto | `/productos` → «Editar» |
| *Nueva* | **Registrar ingreso de stock** (añadida al alcance del Sprint 2; falta registrarla en Jira) | `/inventario/ingreso` |
| *Nueva* | **Actualizar datos del cliente** | `/clientes` → «Editar» |

El resumen que aparece al confirmar una venta es un registro interno, no un comprobante de pago. El método de pago solo se registra: no hay cobros ni pasarelas de pago.

### Sprint 3 (APISUNAT, ambiente de pruebas)

| Historia | Descripción | Dónde se usa |
| --- | --- | --- |
| HU006 | Emitir boleta electrónica a partir de una venta | `/ventas/historial` → venta → «Boleta» |
| HU007 | Emitir factura electrónica para un cliente con RUC válido | `/ventas/historial` → venta → «Factura» |
| HU008 | Ver y consultar el resultado de validación (aceptado, rechazado, pendiente, sin respuesta) | `/comprobantes` y `/comprobantes/:id` |
| *Ajuste* | La identidad del cliente (documento y nombre) no se edita si ya tiene ventas | `/clientes/:id/editar` |

> **Solo ambiente de pruebas.** Los comprobantes se emiten con [APISUNAT](https://docs.apisunat.pe) en su **sandbox** (`https://sandbox.apisunat.pe`), que según su documentación no comunica nada a SUNAT. Por eso un comprobante «Aceptado en pruebas» **no tiene validez tributaria**. La URL del sandbox está fija en el código: no hay variable ni opción para usar producción.

- **Proveedor y documentación.** Todo lo que se envía y se interpreta sale de la documentación oficial: [Configuración API](https://docs.apisunat.pe/configuracion-api) (URL, `Authorization: Bearer`), [Boleta simple 18 %](https://docs.apisunat.pe/facturacion/boleta-de-venta/boleta-simple-18), [Factura simple](https://docs.apisunat.pe/facturacion/factura-electronica/factura-simple) (`POST /api/v3/documents`) y [Consultar estado](https://docs.apisunat.pe/consultar-estado) (`POST /api/v3/status`). Código: `src/lib/server/apisunat/`.
- **Datos enviados.** `documento`, `serie`, `numero`, `fecha_de_emision` y `hora_de_emision` (hora de Lima), `moneda` `PEN`, `tipo_operacion` `0101`, cliente (tipo de documento `1` = DNI o `6` = RUC, número, nombre o razón social y dirección, o `-` si no tiene), y por cada producto: `unidad_de_medida` `NIU`, `descripcion`, `cantidad`, `valor_unitario` (sin IGV, 6 decimales), `porcentaje_igv` `18`, `codigo_tipo_afectacion_igv` `10`, `nombre_tributo` `IGV`; en facturas también `codigo_interno` (SKU). `total` es el total de la venta.
- **IGV.** El precio registrado ya incluye IGV. Valor unitario enviado = precio ÷ 1.18; base imponible = total ÷ 1.18; IGV incluido = total − base; el total no cambia ni se le vuelve a sumar IGV. Si con 6 decimales no se pudiera reconstruir el total exacto, no se envía.
- **Series y números.** `B001` y `F001` por defecto (los de los ejemplos), configurables. Cada intento toma el siguiente número de la serie y **ningún número se reutiliza**, aunque APISUNAT lo rechace o no lo procese. Si APISUNAT responde que un número ya fue emitido (por ejemplo, desde su plataforma web), ese intento queda como «Solicitud no procesada» y el siguiente usa otro número.
- **Estados.** Se guardan los que documenta APISUNAT: `ACEPTADO` → «Aceptado en pruebas», `PENDIENTE` → «Pendiente», `RECHAZADO` → «Rechazado» (con el mensaje recibido). Además: «Solicitud no procesada» cuando APISUNAT responde `success: false` (422 datos, 401 token, 400 duplicado…), con su mensaje; y «Sin respuesta · por confirmar» si se agotó el tiempo, falló la red o respondió 5xx. Ninguno de estos dos se marca jamás como aceptado. APISUNAT.pe no documenta un estado «excepción», así que no se usa.
- **Recursos.** Se guardan y enlazan el XML, el CDR, los PDF (A4 y ticket) y el hash **solo si APISUNAT los devuelve**.
- **Persistencia y consistencia.** La venta, el pago y el stock se confirman una sola vez al registrar la venta; emitir un comprobante no los toca. Antes de llamar a APISUNAT se guarda el intento (estado «Enviando…», número reservado y el cuerpo JSON exacto) en una transacción; la llamada va fuera de la transacción y al final se guarda la respuesta. Cada llamada (emisión o consulta) queda en `comprobante_envios` con el código HTTP, el estado y la respuesta.
- **Sin duplicados (idempotencia).** Una venta solo puede tener un comprobante en curso o emitido (índice único). Si se perdió la respuesta, «Confirmar estado y reintentar» **primero consulta** `/api/v3/status` por serie y número: si APISUNAT lo tiene, adopta su estado; si responde que no lo tiene, reenvía **la misma solicitud con el mismo número**. Si al reenviar APISUNAT indica que ese número ya fue emitido, se consulta otra vez. Un envío que quedó a medias (servidor detenido) se puede consultar pasados 2 minutos.
- **Factura.** Exige que el cliente de la venta esté identificado con RUC de 11 dígitos, prefijo válido y dígito verificador correcto; si no, no se envía e indica qué corregir.
- **Seguridad.** El token solo se lee del servidor (variable `APISUNAT_TOKEN`) y solo viaja en el encabezado `Authorization`. No se guarda en la base de datos, no se registra en consola, no llega al navegador y se elimina de cualquier respuesta antes de guardarla. Si falta configuración, la aplicación indica qué variables faltan (por nombre) y no envía nada.
- **Pantallas.** Vendedor y administrador emiten y consultan el estado. El panel «Información técnica» (ambiente, estado y mensaje de APISUNAT, hash, solicitud enviada y respuestas completas) solo lo ve quien tiene `comprobantes.validar` (administrador).
- **Comprobantes del simulador anterior.** Los generados antes de esta integración (series `SB01`/`SF01`) se conservan como historial, marcados «(simulador)». No existen en APISUNAT y no impiden emitir el comprobante real de esa venta.

### Sprint 4

| Historia | Descripción | Dónde se usa |
| --- | --- | --- |
| HU0011 | Consultar, filtrar, descargar e imprimir comprobantes emitidos | `/comprobantes` y `/comprobantes/:id` |
| HU0013 | Historial de ventas por fecha o rango, con detalle | `/ventas/historial` y `/ventas/:id` |
| HU0015 | Registrar la anulación de un comprobante (APISUNAT, pruebas) | `/comprobantes/:id` → «Anulación» (administrador) |
| HU0020 | Auditoría de operaciones por usuario | `/auditoria` (administrador) |

- **HU0011.** Filtros por número, fecha de emisión (o rango), cliente, DNI/RUC, estado, anulación y origen (APISUNAT o simulador anterior), validados en el servidor. El PDF se descarga o imprime con `GET /api/comprobantes/:id/pdf?formato=a4|ticket`: el servidor descarga el PDF **real** desde el enlace que devolvió APISUNAT (solo `https://sandbox.apisunat.pe`), verifica que sea un PDF y lo entrega; nunca genera uno. Si APISUNAT aún no devolvió el PDF, o es un registro del simulador, se informa que no se puede descargar ni imprimir. Ambos roles consultan y descargan (permiso existente `comprobantes.emitir`).
- **HU0013.** Ventas leídas de la base de datos, filtradas por fecha local (hora de Lima); con una sola fecha se ve ese día. Muestra cantidad y total del periodo. El detalle muestra productos, cantidades, subtotal (base imponible), IGV, total, cliente al momento de la venta, método de pago y estado del comprobante. Se mantiene el permiso existente `ventas.registrar` (la página ya era accesible a ambos roles).
- **HU0015.** Mecanismos documentados por APISUNAT ([Anular comprobante](https://docs.apisunat.pe/facturacion/anular-comprobante)): factura → comunicación de baja `POST /api/v3/voided`; boleta → resumen diario `POST /api/v3/daily-summary` con `accion_resumen: "anular"`. Solo se puede anular un comprobante de APISUNAT **aceptado** y emitido hace **3 días o menos** (plazo de la documentación; pasado ese plazo corresponde una nota de crédito, que SIF-Print no emite). Se pide motivo y confirmación (también validados en el servidor). Se guarda cada solicitud (`comprobante_anulaciones`) y cada llamada con la respuesta real (`anulacion_envios`), el usuario, la fecha y el estado: «Anulado en pruebas» (APISUNAT `ACEPTADO`), «Anulación pendiente» (`PENDIENTE`), «Anulación no aceptada» (4xx o `RECHAZADO`: el comprobante **no** queda anulado) o «Sin respuesta · por verificar» (tiempo agotado, red o 5xx: **nunca** se marca anulado). Sin respuesta, primero se pulsa «Verificar en APISUNAT» (`POST /api/v3/status`, respuesta guardada) y solo después se habilita «Reintentar», que reenvía la misma solicitud. Un comprobante anulado o con anulación en curso no admite otra (índice único). La venta, el pago, el stock y el comprobante original no se modifican. Permiso nuevo `comprobantes.anular` (administrador).
- **HU0020.** Tabla `auditoria` de solo inserción (disparadores de SQLite impiden modificar o borrar filas). Se registran, en la misma transacción que la operación: ventas (con salidas de stock y detalles adicionales), ediciones de detalles adicionales, emisiones, reenvíos y consultas de comprobantes, ingresos, reversiones y correcciones de stock, y solicitudes, verificaciones y reintentos de anulación. Cada evento guarda usuario, fecha y hora, acción, registro afectado y una descripción, sin contraseñas, tokens ni datos de sesión. Las operaciones anteriores a la migración 8 se copiaron con su usuario y fecha originales (marcadas «del historial previo»). Filtros por usuario, fecha o rango y acción. Permiso nuevo `auditoria.consultar` (administrador).

### Funcionalidades adicionales (operación de mostrador e instalador Windows)

| Funcionalidad | Descripción | Dónde se usa |
| --- | --- | --- |
| **Detalles Adicionales** | Anotaciones por venta (adelantos, saldo pendiente, entrega), editables con historial inmutable y auditoría (`venta.detalles`) | `/ventas` y `/ventas/:id` |
| **Constancia de Pedido** | Documento interno imprimible (A4 y Ticket 80 mm) previo a emitir boleta o factura, con aviso de no validez tributaria | `/ventas/:id/constancia` |
| **Sincronización de correlativos** | Búsqueda automática en `/api/v3/status` del siguiente número libre en APISUNAT cuando existen comprobantes previos en la misma serie | Emisión de comprobantes |
| **Instalador Windows (1 clic)** | Empaquetado autónomo (`SIF-Print-Instalador.exe`) con Node portable, lanzador sin consola, Edge `--app`, respaldo diario y UI para `.env` | `npm run package:win` |

## Tecnologías

- **Astro** (renderizado en servidor con el adaptador de Node.js) como framework principal.
- **React** para los formularios interactivos.
- **Tailwind CSS** para los estilos.
- **Node.js + TypeScript** para la lógica del servidor.
- **SQLite** mediante `better-sqlite3` como base de datos.

## Requisitos

- **Node.js 22.18 o superior** (probado con Node.js 24) y npm.
- No se necesita instalar nada más: `better-sqlite3` incluye el binario precompilado para Windows, macOS y Linux, así que no hacen falta Python ni herramientas de compilación.

## Puesta en marcha

Desde la carpeta del proyecto:

```powershell
npm install        # 1. instala las dependencias (solo dentro del proyecto)
npm run db:init    # 2. crea la base de datos y las cuentas de demostración
npm run dev        # 3. inicia la aplicación en modo desarrollo
```

Luego abre <http://localhost:4321> e inicia sesión con una cuenta de demostración.

> Si PowerShell indica que no reconoce `node` o `npm` justo después de instalar Node.js, cierra la terminal y ábrela de nuevo.

Para ejecutar la versión compilada (la que se usaría en producción):

```powershell
npm run build
npm start          # http://localhost:4321
```

Para generar un instalador autónomo de Windows (`.exe` con Node portable y acceso directo de un clic):

```powershell
npm run package:win          # Instalador limpio (sin .env ni base de datos local)
```

El instalador se genera en `entregable/SIF-Print-Instalador.exe` (el entregable compilado está incluido en la carpeta `entregable/` del repositorio). Si deseas poblar datos de prueba de imprenta antes de ejecutar o empaquetar, puedes correr `npm run db:seed`.

### Comandos disponibles

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo con recarga automática. |
| `npm run build` | Compila la aplicación en `dist/`. |
| `npm start` | Ejecuta la versión compilada. |
| `npm run check` | Revisa los tipos de TypeScript y de los archivos Astro. |
| `npm run db:init` | Crea o actualiza la base de datos y agrega las cuentas de demostración que falten. |
| `npm run db:seed` | Pobla productos de imprenta, clientes (DNI/RUC válidos), stock y ventas de muestra sin duplicar. |
| `npm run db:backup` | Crea una copia de seguridad en `respaldos/`. |
| `npm run package:win` | Genera `entregable/SIF-Print-Instalador.exe` limpio para Windows (sin `.env` ni BD local). |
| `npm run package:win:pruebas` | Genera el instalador de pruebas incluyendo `.env` y `data/sif-print.db` locales. |

## Cuentas de demostración

Las crea `npm run db:init` (archivo `scripts/init-db.ts`). Son cuentas **ficticias** para probar los roles; el dominio `.test` no existe en internet.

| Rol | Correo | Contraseña | Para probar |
| --- | --- | --- | --- |
| Administrador | `admin@sifprint.test` | `Admin123!` | Todas las funciones del sprint. |
| Vendedor | `vendedor@sifprint.test` | `Vendedor123!` | Menú restringido y «Permiso denegado». |
| Vendedor (inactiva) | `inactivo@sifprint.test` | `Inactivo123!` | Mensaje de cuenta desactivada. |

En la base de datos solo se guarda el hash de cada contraseña. El comando se puede repetir sin riesgo: si una cuenta ya existe, no se modifica.

**Antes de usar el sistema con datos reales**, crea un administrador propio desde «Usuarios» y desactiva las cuentas de demostración.

## Roles y permisos

Los criterios de aceptación mencionan dos roles. Su distribución de permisos es:

| Función | Permiso | Administrador | Vendedor |
| --- | --- | :---: | :---: |
| Panel de administración (`/admin`) | `panel.admin` | Sí | No |
| Panel del vendedor (`/vendedor`) | `panel.vendedor` | No | Sí |
| Ver productos y buscar por SKU o nombre (`/productos`) | `productos.buscar` | Sí | Sí |
| Registrar producto | `productos.registrar` | Sí | No |
| **Editar producto** (Sprint 2) | `productos.editar` | Sí | No |
| Registrar cliente y ver clientes | `clientes.registrar` | Sí | Sí |
| **Actualizar datos del cliente** | `clientes.editar` | Sí | Sí |
| Crear y editar usuarios, asignar roles | `usuarios.gestionar` | Sí | No |
| **Registrar ventas** (Sprint 2) | `ventas.registrar` | Sí | Sí |
| **Consultar inventario y movimientos** (Sprint 2) | `inventario.consultar` | Sí | No |
| **Registrar ingreso de stock** (Sprint 2) | `inventario.ingresar` | Sí | No |
| **Revertir un ingreso de stock** | `inventario.revertir` | Sí | No |
| **Corregir la cantidad de un ingreso de stock** | `inventario.corregir` | Sí | No |
| **Emitir y consultar boletas y facturas** (Sprint 3, APISUNAT pruebas) | `comprobantes.emitir` | Sí | Sí |
| **Ver el detalle técnico de la validación** (Sprint 3) | `comprobantes.validar` | Sí | No |
| **Anular comprobantes** (Sprint 4, APISUNAT pruebas) | `comprobantes.anular` | Sí | No |
| **Consultar la auditoría** (Sprint 4) | `auditoria.consultar` | Sí | No |

**Reversión de ingresos (migración 4).** Un ingreso manual se revierte desde «Últimos movimientos de stock» en `/inventario`. El ingreso original no se borra ni se edita: se registra un movimiento nuevo de tipo `reversion` que resta la misma cantidad y guarda en `movimiento_revertido_id` el ingreso que revierte, junto con el usuario, la fecha y el motivo. Solo se revierten ingresos (nunca ventas ni otras reversiones), cada ingreso una sola vez (lo garantiza también un índice único) y nunca si dejaría el stock negativo. Las comprobaciones, el cambio de stock y el movimiento se hacen en una sola transacción. La migración 4 reconstruye `movimientos_stock` para admitir el nuevo tipo (SQLite no permite cambiar un `CHECK` con `ALTER TABLE`): copia todas las filas con el mismo id, verifica que el número de filas y sus totales coincidan y, si algo no cuadra, se deshace sin cambiar nada.

Los permisos del Sprint 2 los agrega la migración 2. El vendedor ve el stock de cada producto en el catálogo y al vender, pero solo el administrador abre `/inventario`, registra ingresos y edita productos.

- Tras iniciar sesión, cada rol llega a su propia vista de inicio, con cifras calculadas con los datos guardados (ventas de hoy, productos, clientes y stock bajo). Si no hay datos, se muestran en cero.
- La barra lateral solo muestra las opciones que el rol tiene permitidas.
- La protección **no depende del menú**: `src/middleware.ts` comprueba el permiso de cada página y de cada llamada a la API antes de ejecutarla. Un vendedor que escriba a mano la dirección `/usuarios` o llame directamente a la API recibe «Permiso denegado» (código 403). Las rutas que no figuran en la lista de `src/lib/server/auth/permisos.ts` no son accesibles.
- Los permisos se consultan en cada petición, así que un cambio de rol se aplica de inmediato, sin que el usuario vuelva a iniciar sesión.
- Un administrador no puede cambiar su propio rol ni desactivar su propia cuenta, para no quedarse sin acceso.

**Permisos de los listados.** Los criterios de aceptación no definen quién puede ver los listados, así que no se creó ningún permiso nuevo ni se modificó la base de datos; se reutilizan los existentes:

- `/productos` exige `productos.buscar`: quien puede consultar un producto por SKU ya puede ver su nombre, precio y disponibilidad, y el listado no muestra nada más.
- `/clientes` exige `clientes.registrar`: quien registra clientes ya ve los datos guardados de cualquier cliente cuando repite su DNI o RUC.

Por eso ambos roles ven los dos listados. El vendedor sigue sin poder registrar productos: en `/productos` no se le muestra el botón «Registrar producto» y `/productos/nuevo` le responde «Permiso denegado». Los listados se generan en el servidor después de que `src/middleware.ts` comprueba el permiso; no hay ningún endpoint nuevo en la API.

Los roles y permisos están en las tablas `roles`, `permisos` y `rol_permisos`.

## Sesiones

- **Tiempo de inactividad: 15 minutos.** Cada acción renueva el plazo. Si se supera, la siguiente acción cierra la sesión y lleva al inicio de sesión con un aviso.
- Se puede cambiar con la variable de entorno `SESION_INACTIVIDAD_MINUTOS` (ver «Configuración»).
- La sesión viaja en una cookie `HttpOnly`; en la base de datos se guarda solo el hash del token.
- Al desactivar una cuenta se cierran sus sesiones abiertas.
- El mensaje de credenciales incorrectas es siempre el mismo («Correo o contraseña incorrectos.»), sin indicar cuál de los dos falló. El aviso de cuenta desactivada solo aparece si la contraseña es correcta.

## Base de datos

### Ubicación

El archivo SQLite se guarda en **`data/sif-print.db`**, dentro de la carpeta del proyecto. Junto a él pueden aparecer `sif-print.db-wal` y `sif-print.db-shm`, que son archivos auxiliares de SQLite y forman parte de la base de datos. La carpeta `data/` no se sube a Git.

### Inicialización

```powershell
npm run db:init
```

Crea el archivo si no existe, aplica las migraciones pendientes y agrega las cuentas de demostración que falten. **Nunca borra datos**: se puede ejecutar las veces que haga falta. La aplicación también aplica las migraciones pendientes al arrancar, pero las cuentas de demostración solo las crea este comando.

El esquema está en `src/lib/server/db/migraciones.ts`. Para cambiarlo en otro sprint se agrega una migración nueva al final de la lista; las ya aplicadas no se modifican.

### Tablas

| Tabla | Contenido | Restricción de unicidad |
| --- | --- | --- |
| `usuarios` | Cuentas, hash de contraseña, rol y estado | `correo` (sin distinguir mayúsculas) |
| `roles`, `permisos`, `rol_permisos` | Roles y lo que cada uno puede hacer | `clave` |
| `sesiones` | Sesiones abiertas y su última actividad | hash del token |
| `productos` | SKU, nombre, descripción, precio con IGV, disponibilidad y **stock** | `sku` (sin distinguir mayúsculas) |
| `clientes` | Tipo y número de documento, nombre y contacto | `numero_documento` (DNI o RUC) |
| `metodos_pago` | Catálogo de métodos de pago (Sprint 2) | `clave` |
| `ventas` | Cliente, copia de su identidad al vender (Sprint 3), vendedor, fecha, método de pago, valor de venta, IGV y total | — |
| `venta_detalles` | Productos de cada venta: SKU, nombre, cantidad, precio e importe (Sprint 2) | — |
| `movimientos_stock` | Ingresos y salidas por venta: producto, cantidad, stock antes y después, fecha, usuario y motivo (Sprint 2) | — |
| `comprobantes` | Cada intento de boleta o factura: venta, proveedor (`apisunat` o `simulador-local`), ambiente (`pruebas`), serie y número, estado, motivo, copia del emisor y del cliente, importes, solicitud enviada, estado y mensaje de APISUNAT, hash y enlaces XML/CDR/PDF (Sprint 3) | `serie` + `correlativo`; un comprobante de APISUNAT en curso o emitido por venta |
| `comprobante_envios` | Cada llamada a APISUNAT (emisión o consulta): código HTTP, resultado, estado, mensaje, respuesta sin credenciales, duración, usuario y fecha (migración 7) | — |
| `comprobante_validaciones` | Historial del simulador anterior (solo lectura) | — |
| `migraciones` | Registro de migraciones aplicadas | `version` |

### Migración 2 (Sprint 2)

Es **aditiva**: no borra ni modifica datos existentes. Agrega a `productos` las columnas `stock` (entero, `CHECK (stock >= 0)`, valor inicial 0) y `actualizado_en`, crea las cuatro tablas nuevas y agrega los permisos del Sprint 2.

- **Los productos ya registrados quedan con stock 0**: no se inventan existencias. El administrador debe cargar su stock real con «Inventario» → «Registrar ingreso» (motivo sugerido: «Carga inicial»).
- Se aplica sola al iniciar la aplicación o con `npm run db:init`. **Si el servidor de desarrollo ya estaba abierto, reinícialo**: la conexión se abre una sola vez y la migración se aplica al abrirla. Antes de actualizar una base con datos reales, ejecuta `npm run db:backup`.

### Migración 3 (Actualizar datos del cliente)

También es aditiva: agrega a `clientes` la columna `actualizado_en` (vacía en los clientes existentes) y el permiso `clientes.editar`, asignado al administrador y al vendedor. Se aplica igual que la migración 2 (reiniciando la aplicación o con `npm run db:init`).

- Se conserva la unicidad del DNI/RUC: la restricción `UNIQUE` de `numero_documento` impide guardar un documento que ya tiene otro cliente, y en ese caso no se modifica nada.
- Las ventas guardan el `id` del cliente, así que editar sus datos no borra ni modifica sus ventas. Desde la migración 6, cada venta guarda además una copia de la identidad del cliente.

### Migración 6 (Sprint 3)

Es **aditiva**: usa `ALTER TABLE … ADD COLUMN` y crea tablas nuevas; no reconstruye ni borra nada.

- Agrega a `ventas` las columnas `cliente_tipo_documento`, `cliente_numero_documento` y `cliente_nombre`, con la identidad del cliente al registrar la venta. Las ventas ya existentes se completan con los datos **actuales** de su cliente (antes no se guardaba esta copia, así que es la mejor información disponible). La migración verifica que el número de ventas no cambie y que todas queden con su copia; si no, se deshace.
- Crea `comprobantes` y `comprobante_validaciones`, y los permisos `comprobantes.emitir` (administrador y vendedor) y `comprobantes.validar` (administrador).
- Se aplica sola al iniciar la aplicación o con `npm run db:init`. **Reinicia el servidor de desarrollo** si ya estaba abierto. Antes, ejecuta `npm run db:backup`.

### Migración 7 (Sprint 3, APISUNAT)

Reconstruye `comprobantes` (sus `CHECK` no admitían las series B/F ni el estado `sin_respuesta`) con el mismo procedimiento de las migraciones 4 y 5: crea la tabla nueva, **copia todas las filas con el mismo id** (los comprobantes del simulador quedan con proveedor `simulador-local`), reemplaza la anterior y verifica filas, sumas de control y claves foráneas; si algo no cuadra, se deshace sin cambiar nada. Crea `comprobante_envios` y actualiza la descripción de los permisos `comprobantes.emitir` y `comprobantes.validar` (los roles no cambian). No borra ventas, clientes ni comprobantes. Ejecuta `npm run db:backup` antes y reinicia el servidor de desarrollo.

### Migración 8 (Sprint 4)

Es **aditiva**: crea `comprobante_anulaciones`, `anulacion_envios` y `auditoria` (con disparadores que impiden modificarla o borrarla), copia a `auditoria` las ventas, movimientos manuales de stock y comprobantes existentes con su usuario y fecha (origen `historial`) y agrega los permisos `comprobantes.anular` y `auditoria.consultar` al administrador. No modifica ni borra filas existentes; antes y después compara conteos y sumas de control de ventas, detalles, movimientos, productos, comprobantes, envíos y clientes, y si algo no cuadra se deshace. Se aplica sola al iniciar la aplicación o con `npm run db:init`. Ejecuta antes `npm run db:backup` y reinicia el servidor de desarrollo.

### Migración 9 (Detalles Adicionales en ventas)

Es **aditiva**: agrega la columna `detalles_adicionales` a `ventas` y crea la tabla `venta_detalles_adicionales_historial` (con disparadores de solo inserción que impiden modificar o borrar el historial). Se aplica automáticamente al iniciar la aplicación o con `npm run db:init` sin alterar ventas ni comprobantes existentes.

### Identidad del cliente con ventas

Mientras un cliente no tenga ventas, quien tenga `clientes.editar` puede cambiar su documento y su nombre (nombres y apellidos o razón social), con las validaciones de siempre y sin DNI/RUC duplicados. Desde su primera venta, el tipo y número de documento y el nombre quedan **bloqueados**: el formulario los muestra deshabilitados con un aviso y el servidor rechaza el cambio con `409 IDENTIDAD_BLOQUEADA` aunque se llame directamente a `PUT /api/clientes/:id`. Teléfono, correo y dirección siguen siendo editables. Los permisos no cambiaron.

### Ventas, IGV e inventario

- **Precios con IGV incluido.** El precio de cada producto es el precio final que paga el cliente; el IGV no se suma, se desglosa:
  - importe de cada línea = precio unitario × cantidad;
  - total a pagar = suma de los importes;
  - valor de venta = total ÷ 1.18, redondeado al céntimo; IGV incluido = total − valor de venta (equivale a total × 18 ÷ 118), de modo que valor de venta + IGV = total siempre.
  - Ej.: S/ 118.00 → 100.00 + 18.00; S/ 100.00 → 84.75 + 15.25.
  - El cálculo está en `src/lib/calculos.ts` y lo usan el carrito y el servidor. Al confirmar, el servidor recalcula con los precios de la base de datos; los importes del navegador no se usan.
- **Una sola transacción por venta.** Guardar la venta y sus líneas, descontar el stock y registrar los movimientos ocurre en una transacción `BEGIN IMMEDIATE`: si algo falla, se revierte todo. Dos ventas simultáneas no pueden descontar el mismo stock.
- **Stock nunca negativo:** lo comprueba el servidor antes de cada movimiento y además lo impide un `CHECK` de la tabla.
- La venta guarda una copia del SKU, el nombre y el precio de cada producto: si luego se edita el producto, la venta no cambia.
- Solo se pueden vender productos marcados como «Disponible para la venta» y con stock suficiente.

Detalles de implementación:

- **SKU:** si el campo se deja vacío, el sistema asigna el siguiente correlativo libre con formato `PRD-000001`. También se puede escribir uno propio; si ya existe, se muestra «El SKU … ya está registrado».
- **Disponibilidad:** combina la marca «Disponible para la venta» (editable) con el stock: «No disponible», «Sin stock», «Stock bajo · N u.» o «Disponible · N u.».
- **Precios:** el campo es «Precio de venta (incluye IGV)». Se guardan en céntimos (número entero) para evitar errores de redondeo. Solo se aceptan números positivos con hasta dos decimales (punto o coma); el formulario rechaza letras, signos y valores pegados no válidos, y el servidor vuelve a validar antes de guardar.
- **SKU al editar:** no se puede cambiar; identifica al producto.
- **Contraseñas:** se guardan con `scrypt` (módulo `crypto` de Node.js) y una sal aleatoria por usuario. Nunca en texto plano.
- **Consultas:** todas son parametrizadas y los datos se validan en el servidor (`src/lib/server/validacion.ts`) antes de guardarse.
- **Listados:** `listarProductos` y `listarClientes` (en `src/lib/server/repositorios/`) filtran con `LIKE` parametrizado; los comodines `%` y `_` que escriba el usuario se tratan como texto literal.
- **Búsqueda de productos sin distinguir mayúsculas:** el `LIKE` de SQLite solo ignora mayúsculas en letras ASCII, así que la conexión registra la función SQL `minusculas()` (en `src/lib/server/db/conexion.ts`) y las búsquedas de productos comparan `minusculas(sku)` y `minusculas(nombre)`. Así «ÁRBOL» encuentra «Árbol» y «ÑANDÚ» encuentra «Ñandú».
- **Sugerencias mientras se escribe:** `GET /api/productos?q=texto` (permiso `productos.buscar`) devuelve hasta 8 productos cuyo SKU o nombre contiene el texto: primero el SKU exacto, luego los que empiezan por el texto y después el resto. El buscador espera 250 ms tras la última tecla antes de consultar. La búsqueda exacta `GET /api/productos?sku=` no cambia.
- **Escrituras:** el navegador nunca accede a la base de datos; solo llama a la API del servidor (`/api/...`), que exige sesión, permiso y que la petición provenga del mismo sitio.

### Copia de seguridad

```powershell
npm run db:backup
```

Genera `respaldos/sif-print-AAAAMMDD-HHMMSS.db` y puede ejecutarse con la aplicación en marcha. Guarda esos archivos fuera del equipo (la carpeta `respaldos/` tampoco se sube a Git).

Para **restaurar**: detén la aplicación, borra `data/sif-print.db-wal` y `data/sif-print.db-shm` si existen, y copia el respaldo sobre `data/sif-print.db`.

> No copies `data/sif-print.db` a mano mientras la aplicación está en marcha: los cambios recientes pueden estar aún en el archivo `-wal` y la copia quedaría incompleta. Usa `npm run db:backup`.

## Configuración

Variables de entorno. La aplicación lee también el archivo local `.env` de la carpeta del proyecto (no sobrescribe variables ya definidas; reinicia el servidor tras modificarlo). `.env` está en `.gitignore` y **no se versiona**.

| Variable | Valor por defecto | Descripción |
| --- | --- | --- |
| `SIF_DB_PATH` | `data/sif-print.db` | Ruta del archivo SQLite. |
| `SESION_INACTIVIDAD_MINUTOS` | `15` | Minutos de inactividad antes de cerrar la sesión. |
| `STOCK_BAJO_UMBRAL` | `5` | Un producto tiene **stock bajo** cuando le quedan esta cantidad de unidades o menos. Definido en `src/lib/server/configuracion.ts`; **valor provisional, pendiente de confirmar por el equipo**. |
| `APISUNAT_TOKEN` | — (**obligatoria para emitir; es un secreto**) | Token de la organización de **pruebas** de APISUNAT (sandbox.apisunat.pe → «Organizaciones»). Solo en `.env` o en el entorno del servidor; nunca en el código, el README ni GitHub. |
| `EMISOR_RUC` / `EMISOR_RAZON_SOCIAL` / `EMISOR_DIRECCION` | — (obligatorias para emitir) | Datos de la organización configurada en APISUNAT que se muestran y guardan en cada comprobante. El RUC debe tener 11 dígitos. No son secretos. |
| `APISUNAT_SERIE_BOLETA` / `APISUNAT_SERIE_FACTURA` | `B001` / `F001` | Series habilitadas en la organización de APISUNAT: 4 caracteres, la de boleta empieza con `B` y la de factura con `F`. |
| `APISUNAT_TIEMPO_ESPERA_MS` | `20000` | Tiempo máximo de espera de cada llamada a APISUNAT (1000 a 120000 ms). Si se agota, el comprobante queda «Sin respuesta · por confirmar». |
| `HOST` / `PORT` | `localhost` / `4321` | Dirección y puerto de `npm start`. |

Ejemplo en PowerShell, para probar la expiración con un límite de un minuto:

```powershell
$env:SESION_INACTIVIDAD_MINUTOS = "1"; npm run dev
```

## Cómo probar los criterios de aceptación

1. **HU0017 – Iniciar sesión.** Entra como administrador (llegas a `/admin`) y como vendedor (llegas a `/vendedor`). Prueba una contraseña incorrecta y un correo inexistente: el mensaje es el mismo. Prueba la cuenta inactiva: indica que está desactivada.
2. **HU001 – Registrar producto** (administrador). Registra un producto sin SKU: se muestra el SKU asignado. Registra otro escribiendo ese mismo SKU: avisa que ya está registrado.
3. **HU002 – Buscar producto.** Busca el SKU anterior: muestra nombre, precio y disponibilidad. Busca uno inexistente: indica que no se encontró.
4. **HU003 – Registrar cliente.** Registra un cliente con DNI (8 dígitos) o RUC (11 dígitos). Repite el mismo documento: muestra los datos ya guardados y no crea otro registro.
5. **HU0016 – Registrar usuario** (administrador, «Usuarios» → «Nuevo usuario»). Crea una cuenta con rol. Repite el correo: indica que está en uso. Deja campos vacíos: no registra y señala cuáles faltan.
6. **HU0019 – Roles y permisos.** Compara el menú del administrador con el del vendedor. Como vendedor, abre `http://localhost:4321/usuarios` o `/productos/nuevo`: aparece «Permiso denegado». Como administrador, edita un usuario y cámbiale el rol.
7. **HU0018 – Cerrar sesión.** Pulsa «Cerrar sesión»: vuelves al inicio de sesión y las páginas internas dejan de estar disponibles. Para la expiración, inicia la aplicación con `SESION_INACTIVIDAD_MINUTOS=1`, espera más de un minuto y realiza cualquier acción.

### Listados de productos y clientes

1. **Base vacía.** Entra como administrador y abre «Productos» (`/productos`): aparece «Todavía no hay productos registrados.» con el botón «Registrar producto». Abre «Clientes» (`/clientes`): aparece «Todavía no hay clientes registrados.» con el botón «Registrar cliente».
2. **Después de registrar.** Registra un producto y un cliente y vuelve a cada listado: el producto aparece con SKU, nombre, precio y disponibilidad; el cliente, con nombre, DNI o RUC y los datos de contacto que se hayan completado.
3. **Filtro.** En «Productos» busca parte del SKU o del nombre; en «Clientes», parte del nombre o del documento. Un texto sin coincidencias muestra «Ningún producto (o cliente) coincide con la búsqueda.» y el enlace «Ver todos».
4. **Permisos.** Como vendedor, ambos listados están en el menú; en «Productos» no aparece el botón «Registrar producto». Sin sesión, `/productos` y `/clientes` llevan al inicio de sesión.

### Sprint 2

Antes de empezar, en una base existente, reinicia la aplicación (o ejecuta `npm run db:init`) para aplicar la migración 2. Usa un producto de prueba con precio S/ 118.00 y otro con S/ 100.00 y al menos un cliente registrado.

1. **Ingreso de stock** (administrador, «Inventario» → «Registrar ingreso»). Elige el producto de S/ 118.00, cantidad 5, motivo «Carga inicial»: el stock pasa de 0 a 5 y en «Inventario» aparece el movimiento con fecha, usuario y motivo. Prueba cantidad `0`, `-3`, `2.5` o vacía, o el motivo vacío: no se guarda y se indica el error. Como vendedor, `/inventario/ingreso` responde «Permiso denegado».
2. **HU009 – Consultar stock y stock bajo** (administrador). «Inventario» muestra el stock de cada producto; los que tienen 5 u. o menos aparecen como «Stock bajo» (o «Sin stock») y se pueden filtrar con «Solo stock bajo». El panel de inicio muestra cuántos hay.
3. **HU004 – Agregar producto** (vendedor, «Ventas»). Escribe parte del SKU o del nombre (en mayúsculas o minúsculas): aparece la lista de productos coincidentes. Elige uno con el ratón o con las flechas y Enter: se muestra su nombre, SKU, precio con IGV y stock, y el foco pasa a «Cantidad». Pulsa «Agregar» (o Enter): aparece en el detalle con su precio e importe. También puedes escribir un SKU completo y pulsar Enter sin elegir de la lista. Un SKU inexistente, un producto sin stock o uno «No disponible» muestran un aviso y no se agregan. Un texto sin coincidencias muestra «No se encontraron productos».
4. **HU004 – Cantidad, quitar y sin stock suficiente.** Cambia la cantidad de una línea: su importe y el resumen se actualizan. Pon una cantidad mayor que el stock: la línea muestra «Stock insuficiente…» y «Confirmar venta» queda deshabilitado hasta corregirla. «Quitar» elimina la línea.
5. **HU004/HU0012 – Datos obligatorios.** Pulsa «Confirmar venta» sin productos, sin cliente o sin método de pago: no se confirma y se indica qué falta.
6. **HU005 – Total.** Con una unidad del producto de S/ 118.00, el resumen muestra valor de venta S/ 100.00, IGV incluido S/ 18.00 y total S/ 118.00. Con el de S/ 100.00: S/ 84.75, S/ 15.25 y S/ 100.00. Con ambos: S/ 184.75 + S/ 33.25 = S/ 218.00.
7. **HU004/HU009 – Confirmar.** Elige cliente y método de pago y confirma: aparece «Venta N.° …» con fecha, cliente, vendedor, método, productos e importes. En «Inventario» el stock bajó y hay un movimiento «Venta» por producto con el número de venta.
8. **HU004 – Consistencia.** Prepara la misma venta en dos pestañas con todo el stock de un producto y confírmala en ambas: la segunda se rechaza con «Stock insuficiente…» y el stock no queda negativo. Si ocurre un error en medio de la venta no queda nada guardado: la venta, sus líneas, los descuentos y los movimientos están en una sola transacción.
9. **HU0014 – Editar producto** (administrador, «Productos» → «Editar»). Cambia nombre, descripción, precio o disponibilidad y guarda: el catálogo muestra los datos nuevos y el SKU es el mismo. Borra el nombre o el precio: no se guarda y se marca el campo. Abre `/productos/99999/editar`: indica que el producto no se encontró. Como vendedor no aparece «Editar» y la ruta responde «Permiso denegado».
10. **Campo de precio.** En registrar o editar producto intenta escribir letras, `-` o un tercer decimal, o pega `12abc`: el campo no lo acepta y muestra el motivo. Enviar a la API `"precio":"-5"` o `"1.234"` devuelve error 400.
11. **HU002 – Buscar por SKU dentro de «Productos».** Busca un SKU exacto y pulsa «Buscar» (o Enter sin elegir una sugerencia): aparece primero la ficha «Coincidencia exacta de SKU» con nombre, precio de venta (incluye IGV) y disponibilidad. Un SKU inexistente muestra «No se encontró ningún producto…». La dirección antigua `/productos/buscar` redirige al catálogo.
    - **Sugerencias:** mientras escribes parte del SKU o del nombre aparece la lista de coincidencias. Al elegir una se muestra su ficha (nombre, SKU, precio con IGV y stock) con «Editar» y «Registrar ingreso» si tu rol tiene esos permisos. Sin coincidencias, la lista muestra «No se encontraron productos».
12. **Accesos rápidos.** En «Inicio», el administrador ve «Nueva venta» (azul), «Registrar producto» (magenta) y «Registrar cliente» (amarillo); el vendedor no ve «Registrar producto» porque no tiene ese permiso. Cada botón abre su página. El ingreso de stock sigue en «Inventario» → «Registrar ingreso».

### Actualizar datos del cliente

1. **Actualizar** (vendedor o administrador). En «Clientes», pulsa «Editar» en un cliente, cambia el nombre, el teléfono o la dirección y pulsa «Guardar cambios»: aparece «Cambios guardados» con los datos actuales.
2. **Cliente no encontrado.** Abre `/clientes/99999/editar`: indica que no se encontró el cliente.
3. **Documento duplicado.** Registra otro cliente y, al editar el primero, escribe el DNI o RUC del segundo: se muestra «El DNI/RUC … ya está registrado para otro cliente (…)» y no se guarda nada. Vuelve a «Clientes»: el primero conserva sus datos.
4. **Datos obligatorios.** Borra el número de documento o el nombre y guarda: se marcan los campos y el aviso dice cuáles completar. Un DNI con menos de 8 dígitos o un RUC con menos de 11 también se rechaza. El servidor valida igual aunque se llame directamente a `PUT /api/clientes/:id`.
5. **Datos actualizados.** Vuelve a «Clientes» o abre de nuevo «Editar»: aparecen los datos nuevos. Las ventas del cliente siguen existiendo con los mismos importes.

### Sprint 3 (APISUNAT, ambiente de pruebas)

**Configuración local.** Crea (o edita) el archivo `.env` en la carpeta del proyecto con `APISUNAT_TOKEN`, `EMISOR_RUC`, `EMISOR_RAZON_SOCIAL` y `EMISOR_DIRECCION` (y, si tu organización usa otras, `APISUNAT_SERIE_BOLETA` / `APISUNAT_SERIE_FACTURA`). Comprueba que no se versiona con `git check-ignore -v .env` (debe mostrar la regla de `.gitignore`) y `git status` (no debe aparecer). Reinicia `npm run dev`. Sin el token, la venta muestra «La emisión electrónica no está configurada… Falta: APISUNAT_TOKEN» y no se envía nada.

Antes, registra un cliente con DNI y otro con un RUC válido, y una venta para cada uno.

1. **HU006 – Boleta.** Como vendedor, confirma una venta y pulsa «Emitir boleta o factura» (o abre «Ventas registradas»). Pulsa «Boleta» y confirma: se abre `B001-N` con emisor, cliente, productos, base imponible, IGV incluido y total, y el estado que devolvió APISUNAT («Aceptado en pruebas» o «Pendiente») con los enlaces PDF, XML y CDR que haya devuelto. Volver a pulsar no emite otro.
2. **Confirmar en la plataforma.** Entra a la organización de pruebas en `https://sandbox.apisunat.pe` y busca el comprobante por serie y número (`B001-N`): debe figurar con el mismo estado y total.
3. **HU007 – Factura válida.** En la venta del cliente con RUC pulsa «Factura»: se emite `F001-N` con la razón social y el RUC (tipo de documento `6`).
4. **HU007 – Factura sin RUC.** En la venta del cliente con DNI, «Factura» aparece deshabilitado con el motivo. Un `POST /api/ventas/:id/comprobantes` directo con `{"tipo":"factura"}` responde `422 FACTURA_SIN_RUC` y no envía ni guarda nada.
5. **HU008 – Pendiente.** Si queda «Pendiente», pulsa «Consultar estado» unos minutos después: se consulta `/api/v3/status` y se actualiza con lo que responda APISUNAT.
6. **HU008 – Rechazo o solicitud no procesada.** Si APISUNAT rechaza o no procesa la solicitud (por ejemplo, porque el número ya se usó en su plataforma o la serie no está habilitada), el comprobante muestra «Rechazado» o «Solicitud no procesada» con el mensaje recibido. La venta se conserva y desde ella se puede emitir otro, con el siguiente número.
7. **HU008 – Error de conexión.** Con `APISUNAT_TIEMPO_ESPERA_MS=1000` o sin internet, emite una boleta: queda «Sin respuesta · por confirmar», nunca aceptada, y la venta no permite emitir otro número. Restablece la conexión y pulsa «Confirmar estado y reintentar»: primero consulta y solo reenvía la misma solicitud si APISUNAT no la tiene. El historial muestra cada llamada.
8. **Permisos.** El vendedor emite y consulta, pero no ve «Información técnica». El administrador la ve: ambiente, estado y mensaje de APISUNAT, solicitud enviada y respuestas completas (sin el token).
9. **Identidad del cliente.** Edita un cliente **sin** ventas: puedes cambiar su nombre y su DNI. Edita uno **con** ventas: documento y nombre aparecen deshabilitados con un aviso, y puedes guardar teléfono, correo y dirección. Un `PUT` directo que cambie el nombre responde `409 IDENTIDAD_BLOQUEADA`.

### Sprint 4

1. **HU0011 – Listado y filtros.** En `/comprobantes` filtra por número (`B001-1`), una fecha («desde» solo) o un rango, cliente, DNI/RUC, estado, anulación y origen. Un rango invertido muestra un aviso. Los registros del simulador aparecen como «Simulador anterior».
2. **HU0011 – Detalle, descarga e impresión.** Abre un comprobante de APISUNAT: «Descargar PDF A4/ticket» baja el PDF real de APISUNAT; «Imprimir» lo abre en el diálogo de impresión. En un registro del simulador se indica que no tiene PDF. Sin conexión, se informa que no se pudo obtener.
3. **HU0013 – Historial.** En «Historial de ventas» usa «Hoy», una fecha o un rango: solo aparecen las ventas de ese periodo, con su cantidad y total. Abre una para ver productos, subtotal, IGV, total, cliente, método de pago y comprobante.
4. **HU0015 – Anulación no permitida.** Como administrador abre un comprobante emitido hace más de 3 días o del simulador: se muestra el motivo y no se envía nada (`POST /api/comprobantes/:id/anulacion` directo responde `422 NO_ELEGIBLE`). Como vendedor, la sección no aparece y la API responde 403.
5. **HU0015 – Anulación permitida.** Emite una boleta o factura y, el mismo día, pulsa «Anular comprobante», revisa el resumen, escribe el motivo y confirma. Se muestra el estado que devolvió APISUNAT. Volver a intentarlo informa que ya fue anulado (o que está pendiente). La venta y el stock no cambian.
6. **HU0015 – Sin conexión.** Con `APISUNAT_TIEMPO_ESPERA_MS=1000` o sin internet, solicita la anulación: queda «Sin respuesta · por verificar». «Reintentar» está deshabilitado hasta pulsar «Verificar en APISUNAT» con conexión.
7. **HU0020 – Auditoría.** Como administrador abre `/auditoria` y filtra por usuario y fecha: aparecen las ventas, emisiones, anulaciones y cambios de stock con quién y cuándo. Como vendedor, `/auditoria` responde «Permiso denegado».

## Estructura del proyecto

```
instalador/
  Lanzador.cs           Lanzador nativo Windows (SIF-Print.exe) en modo app y bandeja
  Instalador.cs         Asistente de instalación y desinstalación para Windows
  generar-icono.ps1     Genera el ícono .ico multi-resolución desde la identidad CMYK
  SIF-Print.iss         Script opcional para compilar con Inno Setup 6
  .env.ejemplo          Plantilla de configuración sin credenciales
scripts/
  init-db.ts            Inicializa la base de datos y las cuentas de demostración
  seed-demo.ts          Pobla catálogo, clientes (DNI/RUC válidos) y ventas de prueba
  backup-db.ts          Copia de seguridad consistente de SQLite
  crear-instalador.ps1  Empaqueta dist/, Node portable y lanzador en entregable/
src/
  middleware.ts         Sesión, expiración y permisos de cada ruta
  layouts/              Plantillas (Base y App con el menú según el rol)
  components/           Componentes Astro y, en react/, los formularios interactivos
  pages/                Páginas y, en api/, los endpoints del servidor
  lib/
    tipos.ts            Tipos compartidos
    calculos.ts         Importes de la venta e IGV incluido (cliente y servidor)
    documentos.ts       Validación de RUC (dígito verificador) y DNI
    cliente/api.ts      Llamadas a la API desde los formularios
    server/
      db/               Conexión SQLite y migraciones
      auth/             Contraseñas, sesiones y permisos
      repositorios/     Productos, clientes, usuarios, ventas, inventario, comprobantes, auditoría y resumen
      apisunat/         Cliente HTTP de APISUNAT (sandbox) y armado del JSON de boleta/factura
      validacion.ts     Validación de datos de entrada
      configuracion.ts  Parámetros revisables, carga de .env y configuración de APISUNAT
data/                   Base de datos SQLite (no se versiona)
respaldos/              Copias de seguridad (no se versiona)
entregable/             Instalador .exe compilado (SIF-Print-Instalador.exe) y LEEME.txt
```

## Estado del repositorio

El repositorio está conectado a GitHub y `.gitignore` excluye `node_modules/`, `dist/`, `.astro/`, `data/`, `respaldos/`, `instalador/build/`, `.env` y `.env.*`, de modo que las bases de datos locales y carpetas de trabajo no se suben al repositorio. El instalador compilado para pruebas se incluye en `entregable/SIF-Print-Instalador.exe`.

## Solución de problemas

**Los formularios de React aparecen un instante y desaparecen; la consola muestra `_jsxDEV is not a function`.**

*Causa:* antes, `astro dev`, `astro check` y `astro build` compartían la caché de dependencias de Vite (`node_modules/.vite/deps`). `check` y `build` la regeneraban en modo producción, donde `react/jsx-dev-runtime` exporta `jsxDEV = undefined`. Un servidor de desarrollo que ya estaba abierto seguía usando esa caché y React fallaba al hidratar el formulario.

*Corrección:* `astro.config.mjs` incluye la integración `cachePorComando`, que da a cada comando su propia caché (`node_modules/.vite/dev`, `.../build`, `.../sync`). Ahora se puede ejecutar `npm run check` o `npm run build` con `npm run dev` abierto.

*Si vuelve a aparecer el error:* asegúrate de que el servidor de desarrollo de verdad se reinició. Astro 7 no inicia un segundo `astro dev` en el mismo proyecto: si ya hay uno abierto, solo muestra «Another astro dev server is already running» con su dirección y termina, y el servidor antiguo sigue en marcha. Para reemplazarlo:

1. Detén el servidor existente: `npx astro dev stop`, o cierra su ventana o terminal.
2. Inícialo de nuevo con `npm run dev` y recarga el navegador sin caché (`Ctrl + Shift + R`).

## Limitaciones conocidas

- No hay cambio ni recuperación de contraseña: no forma parte de las historias del Sprint 1. Si alguien la olvida, el administrador debe crearle una cuenta nueva.
- El inicio de sesión no limita los intentos fallidos.
- Los listados no tienen paginación. No hay eliminación de productos ni de clientes.
- No hay anulación de ventas. Una venta confirmada no se puede modificar desde la aplicación (anular su comprobante no la cambia).
- Los comprobantes se emiten y anulan **solo en el ambiente de pruebas** de APISUNAT y no tienen validez tributaria. No hay notas de crédito o débito, por lo que un comprobante con más de 3 días no se puede anular desde la aplicación.
- APISUNAT no documenta cómo consultar el estado de una anulación ni un estado «ANULADO»: una anulación «pendiente» no se actualiza sola. «Verificar en APISUNAT» guarda la respuesta de `/api/v3/status`, pero no cambia el estado de la anulación.
- Un comprobante anulado no habilita emitir otro para la misma venta.
- La unidad de medida enviada es siempre `NIU` (unidad) y la operación, venta interna gravada (`0101`, afectación `10`), como en los ejemplos oficiales. Si la imprenta factura servicios con otra unidad, habrá que agregar ese dato al producto.
- APISUNAT calcula el desglose del XML a partir del valor unitario; por redondeo, su base imponible podría diferir en un céntimo de la que muestra SIF-Print. El total siempre es el de la venta.
- La numeración la lleva SIF-Print y, antes de emitir en una serie, consulta `/api/v3/status` (búsqueda exponencial/binaria) para saltar correlativos que ya existan en APISUNAT de pruebas o de otro sistema previo. Aun así, APISUNAT no expone un listado completo de comprobantes ni permite reconstruir ventas antiguas desde su API.
- Solo existen ingresos de stock y salidas por venta; no hay ajustes por merma o inventario físico.
- La pantalla de ventas carga la lista completa de clientes; con muchos clientes convendría una búsqueda en el servidor.
- «Ventas de hoy» usa la fecha local del equipo donde corre el servidor.
- No se incluyen pruebas automatizadas; los criterios de aceptación se verificaron manualmente.
- Fuera de `localhost`, la aplicación debe publicarse con HTTPS para que la cookie de sesión viaje cifrada.
