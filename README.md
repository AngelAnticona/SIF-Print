# SIF-Print — Sprint 1

Aplicación web para una imprenta. Este repositorio contiene **únicamente el Sprint 1**: productos, clientes, usuarios, inicio y cierre de sesión, y roles con permisos.

| Historia | Descripción | Dónde se usa |
| --- | --- | --- |
| HU001 | Registrar producto (el sistema asigna el SKU) | `/productos/nuevo` |
| HU002 | Buscar producto mediante SKU | `/productos/buscar` |
| HU003 | Registrar cliente (DNI o RUC) | `/clientes/nuevo` |
| HU0016 | Registrar nuevo usuario del sistema | `/usuarios/nuevo` |
| HU0017 | Iniciar sesión | `/login` |
| HU0018 | Cerrar sesión y expiración por inactividad | Botón «Cerrar sesión» |
| HU0019 | Asignar roles y permisos | `/usuarios` → «Editar» |

Además de las historias del sprint, hay dos listados de consulta (solo lectura):

| Listado | Descripción | Dónde se usa |
| --- | --- | --- |
| Productos | Productos registrados, con filtro por SKU o nombre | `/productos` |
| Clientes | Clientes registrados, con filtro por nombre, DNI o RUC | `/clientes` |

No incluye ventas, inventario, facturación, auditoría ni comprobantes: pertenecen a otros sprints.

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

### Comandos disponibles

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo con recarga automática. |
| `npm run build` | Compila la aplicación en `dist/`. |
| `npm start` | Ejecuta la versión compilada. |
| `npm run check` | Revisa los tipos de TypeScript y de los archivos Astro. |
| `npm run db:init` | Crea o actualiza la base de datos y agrega las cuentas de demostración que falten. |
| `npm run db:backup` | Crea una copia de seguridad en `respaldos/`. |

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

| Función | Administrador | Vendedor |
| --- | :---: | :---: |
| Panel de administración (`/admin`) | Sí | No |
| Panel del vendedor (`/vendedor`) | No | Sí |
| Buscar producto por SKU | Sí | Sí |
| Ver el listado de productos (`/productos`) | Sí | Sí |
| Registrar producto | Sí | No |
| Registrar cliente | Sí | Sí |
| Ver el listado de clientes (`/clientes`) | Sí | Sí |
| Crear y editar usuarios, asignar roles | Sí | No |

- Tras iniciar sesión, cada rol llega a su propia vista de inicio.
- El menú solo muestra las opciones que el rol tiene permitidas.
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
| `productos` | SKU, nombre, descripción, precio y disponibilidad | `sku` (sin distinguir mayúsculas) |
| `clientes` | Tipo y número de documento, nombre y contacto | `numero_documento` (DNI o RUC) |
| `migraciones` | Registro de migraciones aplicadas | `version` |

Detalles de implementación:

- **SKU:** si el campo se deja vacío, el sistema asigna el siguiente correlativo libre con formato `PRD-000001`. También se puede escribir uno propio; si ya existe, se muestra «El SKU … ya está registrado».
- **Disponibilidad:** es una marca «Disponible / No disponible» que se indica al registrar el producto. El control de existencias corresponde al sprint de inventario.
- **Precios:** se guardan en céntimos (número entero) para evitar errores de redondeo.
- **Contraseñas:** se guardan con `scrypt` (módulo `crypto` de Node.js) y una sal aleatoria por usuario. Nunca en texto plano.
- **Consultas:** todas son parametrizadas y los datos se validan en el servidor (`src/lib/server/validacion.ts`) antes de guardarse.
- **Listados:** `listarProductos` y `listarClientes` (en `src/lib/server/repositorios/`) filtran con `LIKE` parametrizado; los comodines `%` y `_` que escriba el usuario se tratan como texto literal.
- **Escrituras:** el navegador nunca accede a la base de datos; solo llama a la API del servidor (`/api/...`), que exige sesión, permiso y que la petición provenga del mismo sitio.

### Copia de seguridad

```powershell
npm run db:backup
```

Genera `respaldos/sif-print-AAAAMMDD-HHMMSS.db` y puede ejecutarse con la aplicación en marcha. Guarda esos archivos fuera del equipo (la carpeta `respaldos/` tampoco se sube a Git).

Para **restaurar**: detén la aplicación, borra `data/sif-print.db-wal` y `data/sif-print.db-shm` si existen, y copia el respaldo sobre `data/sif-print.db`.

> No copies `data/sif-print.db` a mano mientras la aplicación está en marcha: los cambios recientes pueden estar aún en el archivo `-wal` y la copia quedaría incompleta. Usa `npm run db:backup`.

## Configuración

Variables de entorno opcionales (ninguna es un secreto):

| Variable | Valor por defecto | Descripción |
| --- | --- | --- |
| `SIF_DB_PATH` | `data/sif-print.db` | Ruta del archivo SQLite. |
| `SESION_INACTIVIDAD_MINUTOS` | `15` | Minutos de inactividad antes de cerrar la sesión. |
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

## Estructura del proyecto

```
scripts/
  init-db.ts            Inicializa la base de datos y las cuentas de demostración
  backup-db.ts          Copia de seguridad
src/
  middleware.ts         Sesión, expiración y permisos de cada ruta
  layouts/              Plantillas (Base y App con el menú según el rol)
  components/           Componentes Astro y, en react/, los formularios interactivos
  pages/                Páginas y, en api/, los endpoints del servidor
  lib/
    tipos.ts            Tipos compartidos
    cliente/api.ts      Llamadas a la API desde los formularios
    server/
      db/               Conexión SQLite y migraciones
      auth/             Contraseñas, sesiones y permisos
      repositorios/     Operaciones de productos, clientes y usuarios
      validacion.ts     Validación de datos de entrada
data/                   Base de datos SQLite (no se versiona)
respaldos/              Copias de seguridad (no se versiona)
```

## Definition of Done

Según la Definition of Done del informe, para dar por terminado el Sprint 1 el equipo aún debe:

- [ ] **Integrar el código en el repositorio de GitHub** del equipo (esta carpeta todavía no es un repositorio Git).
- [ ] **Solicitar la revisión de otro integrante** mediante un pull request y atender sus observaciones.

`.gitignore` ya excluye `node_modules/`, `dist/`, `data/` y `respaldos/`, de modo que ni la base de datos ni las copias de seguridad se suben al repositorio.

## Limitaciones conocidas

- No hay cambio ni recuperación de contraseña: no forma parte de las historias del Sprint 1. Si alguien la olvida, el administrador debe crearle una cuenta nueva.
- El inicio de sesión no limita los intentos fallidos.
- La disponibilidad del producto es una marca manual; aún no existe la edición de productos ni el control de existencias.
- Los listados de productos y clientes son de solo lectura y no tienen paginación: no hay edición ni eliminación de productos o clientes.
- No se incluyen pruebas automatizadas; los criterios de aceptación se verificaron manualmente.
- Fuera de `localhost`, la aplicación debe publicarse con HTTPS para que la cookie de sesión viaje cifrada.
