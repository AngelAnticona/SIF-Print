import type Database from 'better-sqlite3';

interface Migracion {
  version: number;
  nombre: string;
  sql: string;
  /**
   * Comprobaciones previas y posteriores, dentro de la misma transacción. Si
   * `despues` lanza un error, la migración entera se deshace.
   */
  antes?: (db: Database.Database) => unknown;
  despues?: (db: Database.Database, previo: unknown) => void;
  /**
   * Desactiva las claves foráneas mientras se ejecuta (solo para reconstruir
   * tablas que se referencian a sí mismas, como recomienda SQLite). La
   * migración debe comprobar `foreign_key_check` en `despues`.
   */
  sinClavesForaneas?: boolean;
}

/**
 * Migraciones del esquema, en orden. Para cambiar el esquema se AGREGA una
 * migración nueva al final; las ya publicadas no se modifican.
 */
const MIGRACIONES: Migracion[] = [
  {
    version: 1,
    nombre: 'sprint1_esquema_inicial',
    sql: `
      CREATE TABLE roles (
        id          INTEGER PRIMARY KEY,
        clave       TEXT NOT NULL UNIQUE,
        nombre      TEXT NOT NULL,
        ruta_inicio TEXT NOT NULL
      );

      CREATE TABLE permisos (
        id          INTEGER PRIMARY KEY,
        clave       TEXT NOT NULL UNIQUE,
        descripcion TEXT NOT NULL
      );

      CREATE TABLE rol_permisos (
        rol_id     INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
        permiso_id INTEGER NOT NULL REFERENCES permisos(id) ON DELETE CASCADE,
        PRIMARY KEY (rol_id, permiso_id)
      ) WITHOUT ROWID;

      CREATE TABLE usuarios (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre         TEXT NOT NULL,
        correo         TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash  TEXT NOT NULL,
        rol_id         INTEGER NOT NULL REFERENCES roles(id),
        activo         INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
        creado_en      TEXT NOT NULL DEFAULT (datetime('now')),
        actualizado_en TEXT NOT NULL DEFAULT (datetime('now'))
      );

      -- Sesiones de inicio de sesión. Se guarda el hash del token, no el token.
      CREATE TABLE sesiones (
        token_hash       TEXT PRIMARY KEY,
        usuario_id       INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
        creada_en        INTEGER NOT NULL,
        ultima_actividad INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX idx_sesiones_usuario ON sesiones(usuario_id);

      CREATE TABLE productos (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        sku             TEXT NOT NULL UNIQUE COLLATE NOCASE,
        nombre          TEXT NOT NULL,
        descripcion     TEXT,
        precio_centimos INTEGER NOT NULL CHECK (precio_centimos > 0),
        disponible      INTEGER NOT NULL DEFAULT 1 CHECK (disponible IN (0, 1)),
        creado_en       TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE clientes (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        tipo_documento   TEXT NOT NULL CHECK (tipo_documento IN ('DNI', 'RUC')),
        numero_documento TEXT NOT NULL UNIQUE,
        nombre           TEXT NOT NULL,
        telefono         TEXT,
        correo           TEXT,
        direccion        TEXT,
        creado_en        TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK (
          (tipo_documento = 'DNI' AND length(numero_documento) = 8) OR
          (tipo_documento = 'RUC' AND length(numero_documento) = 11)
        )
      );

      -- Datos de referencia: roles y permisos del Sprint 1.
      INSERT INTO roles (id, clave, nombre, ruta_inicio) VALUES
        (1, 'administrador', 'Administrador', '/admin'),
        (2, 'vendedor',      'Vendedor',      '/vendedor');

      INSERT INTO permisos (id, clave, descripcion) VALUES
        (1, 'panel.admin',         'Ver el panel de administración'),
        (2, 'panel.vendedor',      'Ver el panel del vendedor'),
        (3, 'productos.registrar', 'Registrar productos'),
        (4, 'productos.buscar',    'Buscar productos por SKU'),
        (5, 'clientes.registrar',  'Registrar clientes'),
        (6, 'usuarios.gestionar',  'Crear y editar usuarios y asignar roles');

      INSERT INTO rol_permisos (rol_id, permiso_id) VALUES
        (1, 1), (1, 3), (1, 4), (1, 5), (1, 6),
        (2, 2), (2, 4), (2, 5);
    `,
  },
  {
    // Aditiva: no modifica ni borra filas existentes. Los productos ya
    // registrados empiezan con stock 0 (no se inventan existencias); el
    // administrador las carga con «Registrar ingreso de stock».
    version: 2,
    nombre: 'sprint2_ventas_inventario',
    sql: `
      ALTER TABLE productos ADD COLUMN stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0);
      ALTER TABLE productos ADD COLUMN actualizado_en TEXT;

      -- Catálogo de métodos de pago (HU0012). Solo se registra el método: no hay cobro real.
      CREATE TABLE metodos_pago (
        clave  TEXT PRIMARY KEY,
        nombre TEXT NOT NULL,
        orden  INTEGER NOT NULL,
        activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1))
      ) WITHOUT ROWID;

      INSERT INTO metodos_pago (clave, nombre, orden) VALUES
        ('efectivo',      'Efectivo',                      1),
        ('tarjeta',       'Tarjeta de débito o crédito',   2),
        ('transferencia', 'Transferencia bancaria',        3),
        ('billetera',     'Billetera digital (Yape, Plin)', 4);

      -- Ventas (HU004, HU005, HU0012). Los importes están en céntimos y los
      -- precios incluyen IGV: total = valor de venta + IGV incluido.
      CREATE TABLE ventas (
        id                   INTEGER PRIMARY KEY AUTOINCREMENT,
        cliente_id           INTEGER NOT NULL REFERENCES clientes(id),
        usuario_id           INTEGER NOT NULL REFERENCES usuarios(id),
        metodo_pago          TEXT NOT NULL REFERENCES metodos_pago(clave),
        valor_venta_centimos INTEGER NOT NULL CHECK (valor_venta_centimos >= 0),
        igv_centimos         INTEGER NOT NULL CHECK (igv_centimos >= 0),
        total_centimos       INTEGER NOT NULL CHECK (total_centimos > 0),
        creada_en            TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK (valor_venta_centimos + igv_centimos = total_centimos)
      );
      CREATE INDEX idx_ventas_creada_en ON ventas(creada_en);
      CREATE INDEX idx_ventas_usuario ON ventas(usuario_id);

      -- Se copian SKU, nombre y precio para que la venta no cambie si luego se edita el producto.
      CREATE TABLE venta_detalles (
        id                       INTEGER PRIMARY KEY AUTOINCREMENT,
        venta_id                 INTEGER NOT NULL REFERENCES ventas(id),
        producto_id              INTEGER NOT NULL REFERENCES productos(id),
        sku                      TEXT NOT NULL,
        nombre                   TEXT NOT NULL,
        cantidad                 INTEGER NOT NULL CHECK (cantidad > 0),
        precio_unitario_centimos INTEGER NOT NULL CHECK (precio_unitario_centimos > 0),
        importe_centimos         INTEGER NOT NULL CHECK (importe_centimos = precio_unitario_centimos * cantidad)
      );
      CREATE INDEX idx_venta_detalles_venta ON venta_detalles(venta_id);

      -- Movimientos de stock (HU009 e ingreso de stock). La cantidad es siempre
      -- positiva; el tipo indica si suma (ingreso) o resta (venta).
      CREATE TABLE movimientos_stock (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        producto_id      INTEGER NOT NULL REFERENCES productos(id),
        tipo             TEXT NOT NULL CHECK (tipo IN ('ingreso', 'venta')),
        cantidad         INTEGER NOT NULL CHECK (cantidad > 0),
        stock_anterior   INTEGER NOT NULL CHECK (stock_anterior >= 0),
        stock_resultante INTEGER NOT NULL CHECK (stock_resultante >= 0),
        motivo           TEXT NOT NULL,
        usuario_id       INTEGER NOT NULL REFERENCES usuarios(id),
        venta_id         INTEGER REFERENCES ventas(id),
        creado_en        TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK (
          (tipo = 'ingreso' AND stock_resultante = stock_anterior + cantidad) OR
          (tipo = 'venta'   AND stock_resultante = stock_anterior - cantidad)
        )
      );
      CREATE INDEX idx_movimientos_producto ON movimientos_stock(producto_id);
      CREATE INDEX idx_movimientos_creado_en ON movimientos_stock(creado_en);

      INSERT INTO permisos (id, clave, descripcion) VALUES
        (7,  'ventas.registrar',     'Registrar ventas'),
        (8,  'productos.editar',     'Actualizar datos de productos'),
        (9,  'inventario.consultar', 'Consultar stock y movimientos'),
        (10, 'inventario.ingresar',  'Registrar ingresos de stock');

      INSERT INTO rol_permisos (rol_id, permiso_id) VALUES
        (1, 7), (1, 8), (1, 9), (1, 10),
        (2, 7);
    `,
  },
  {
    // Aditiva: agrega la fecha de última actualización del cliente (vacía en
    // los clientes existentes) y el permiso para actualizar sus datos, asignado
    // a ambos roles. No modifica ni borra filas existentes.
    version: 3,
    nombre: 'actualizar_datos_cliente',
    sql: `
      ALTER TABLE clientes ADD COLUMN actualizado_en TEXT;

      INSERT INTO permisos (id, clave, descripcion) VALUES
        (11, 'clientes.editar', 'Actualizar datos de clientes');

      INSERT INTO rol_permisos (rol_id, permiso_id) VALUES
        (1, 11),
        (2, 11);
    `,
  },
  {
    // Reversión de ingresos de stock. SQLite no permite cambiar un CHECK con
    // ALTER TABLE, así que `movimientos_stock` se reconstruye siguiendo el
    // procedimiento recomendado por SQLite: se crea la tabla nueva, se COPIAN
    // todas las filas con el mismo id y se reemplaza la anterior. Todo ocurre en
    // una transacción y se verifica que el número de filas y sus totales
    // coincidan; si algo no cuadra, la migración se deshace y no cambia nada.
    // Nada referencia a `movimientos_stock`, por lo que ninguna otra tabla se ve
    // afectada. Los movimientos existentes se conservan tal cual.
    version: 4,
    nombre: 'reversion_ingresos_stock',
    antes: (db) => resumenMovimientos(db),
    despues: (db, previo) => {
      const actual = resumenMovimientos(db);
      if (JSON.stringify(actual) !== JSON.stringify(previo)) {
        throw new Error('La copia de movimientos_stock no coincide con el original; migración cancelada.');
      }
      const fallas = db.pragma('foreign_key_check') as unknown[];
      if (fallas.length > 0) throw new Error('La migración dejó referencias no válidas; migración cancelada.');
    },
    sql: `
      CREATE TABLE movimientos_stock_v4 (
        id                      INTEGER PRIMARY KEY AUTOINCREMENT,
        producto_id             INTEGER NOT NULL REFERENCES productos(id),
        tipo                    TEXT NOT NULL CHECK (tipo IN ('ingreso', 'venta', 'reversion')),
        cantidad                INTEGER NOT NULL CHECK (cantidad > 0),
        stock_anterior          INTEGER NOT NULL CHECK (stock_anterior >= 0),
        stock_resultante        INTEGER NOT NULL CHECK (stock_resultante >= 0),
        motivo                  TEXT NOT NULL,
        usuario_id              INTEGER NOT NULL REFERENCES usuarios(id),
        venta_id                INTEGER REFERENCES ventas(id),
        -- Solo en las reversiones: el ingreso que se revierte.
        movimiento_revertido_id INTEGER REFERENCES movimientos_stock(id),
        creado_en               TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK (
          (tipo = 'ingreso'   AND stock_resultante = stock_anterior + cantidad AND movimiento_revertido_id IS NULL) OR
          (tipo = 'venta'     AND stock_resultante = stock_anterior - cantidad AND movimiento_revertido_id IS NULL) OR
          (tipo = 'reversion' AND stock_resultante = stock_anterior - cantidad AND movimiento_revertido_id IS NOT NULL
                              AND venta_id IS NULL)
        )
      );

      INSERT INTO movimientos_stock_v4
        (id, producto_id, tipo, cantidad, stock_anterior, stock_resultante, motivo, usuario_id, venta_id, creado_en)
      SELECT id, producto_id, tipo, cantidad, stock_anterior, stock_resultante, motivo, usuario_id, venta_id, creado_en
        FROM movimientos_stock;

      DROP TABLE movimientos_stock;
      ALTER TABLE movimientos_stock_v4 RENAME TO movimientos_stock;

      CREATE INDEX idx_movimientos_producto ON movimientos_stock(producto_id);
      CREATE INDEX idx_movimientos_creado_en ON movimientos_stock(creado_en);
      -- Un ingreso solo puede revertirse una vez.
      CREATE UNIQUE INDEX idx_movimientos_revertido
        ON movimientos_stock(movimiento_revertido_id) WHERE movimiento_revertido_id IS NOT NULL;

      INSERT INTO permisos (id, clave, descripcion) VALUES
        (12, 'inventario.revertir', 'Revertir ingresos de stock');

      INSERT INTO rol_permisos (rol_id, permiso_id) VALUES (1, 12);
    `,
  },
  {
    // Corrección de ingresos de stock. Agrega el tipo de movimiento `ajuste`,
    // que rectifica la cantidad registrada en un ingreso sin modificarlo ni
    // borrarlo. Como en la migración 4, el CHECK obliga a reconstruir la tabla:
    // se COPIAN todas las filas con el mismo id y se verifica la copia; si algo
    // no cuadra, la migración se deshace y no cambia nada. Ahora la tabla se
    // referencia a sí misma (reversiones), por eso las claves foráneas se
    // desactivan durante la copia y se comprueban con foreign_key_check antes
    // de confirmar.
    version: 5,
    nombre: 'correccion_ingresos_stock',
    sinClavesForaneas: true,
    antes: (db) => [resumenMovimientos(db), resumenReferencias(db)],
    despues: (db, previo) => {
      const actual = [resumenMovimientos(db), resumenReferencias(db)];
      if (JSON.stringify(actual) !== JSON.stringify(previo)) {
        throw new Error('La copia de movimientos_stock no coincide con el original; migración cancelada.');
      }
      const fallas = db.pragma('foreign_key_check') as unknown[];
      if (fallas.length > 0) throw new Error('La migración dejó referencias no válidas; migración cancelada.');
    },
    sql: `
      CREATE TABLE movimientos_stock_v5 (
        id                      INTEGER PRIMARY KEY AUTOINCREMENT,
        producto_id             INTEGER NOT NULL REFERENCES productos(id),
        tipo                    TEXT NOT NULL CHECK (tipo IN ('ingreso', 'venta', 'reversion', 'ajuste')),
        -- Siempre positiva. En un ajuste es el valor absoluto de la diferencia.
        cantidad                INTEGER NOT NULL CHECK (cantidad > 0),
        stock_anterior          INTEGER NOT NULL CHECK (stock_anterior >= 0),
        stock_resultante        INTEGER NOT NULL CHECK (stock_resultante >= 0),
        motivo                  TEXT NOT NULL,
        usuario_id              INTEGER NOT NULL REFERENCES usuarios(id),
        venta_id                INTEGER REFERENCES ventas(id),
        -- Solo en las reversiones: el ingreso que se revierte.
        movimiento_revertido_id INTEGER REFERENCES movimientos_stock(id),
        -- Solo en los ajustes: el ingreso corregido, la cantidad que registraba
        -- antes de esta corrección (la original o la de la corrección anterior)
        -- y la cantidad corregida.
        movimiento_corregido_id INTEGER REFERENCES movimientos_stock(id),
        cantidad_anterior       INTEGER,
        cantidad_corregida      INTEGER,
        creado_en               TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK (
          (tipo = 'ajuste'
            AND movimiento_corregido_id IS NOT NULL AND movimiento_revertido_id IS NULL AND venta_id IS NULL
            AND cantidad_anterior > 0 AND cantidad_corregida > 0 AND cantidad_corregida <> cantidad_anterior
            AND stock_resultante = stock_anterior + (cantidad_corregida - cantidad_anterior)
            AND cantidad = abs(cantidad_corregida - cantidad_anterior))
          OR
          (tipo <> 'ajuste'
            AND movimiento_corregido_id IS NULL AND cantidad_anterior IS NULL AND cantidad_corregida IS NULL
            AND (
              (tipo = 'ingreso'   AND stock_resultante = stock_anterior + cantidad AND movimiento_revertido_id IS NULL) OR
              (tipo = 'venta'     AND stock_resultante = stock_anterior - cantidad AND movimiento_revertido_id IS NULL) OR
              (tipo = 'reversion' AND stock_resultante = stock_anterior - cantidad AND movimiento_revertido_id IS NOT NULL
                                  AND venta_id IS NULL)
            ))
        )
      );

      INSERT INTO movimientos_stock_v5
        (id, producto_id, tipo, cantidad, stock_anterior, stock_resultante, motivo, usuario_id, venta_id,
         movimiento_revertido_id, creado_en)
      SELECT id, producto_id, tipo, cantidad, stock_anterior, stock_resultante, motivo, usuario_id, venta_id,
             movimiento_revertido_id, creado_en
        FROM movimientos_stock;

      DROP TABLE movimientos_stock;
      ALTER TABLE movimientos_stock_v5 RENAME TO movimientos_stock;

      CREATE INDEX idx_movimientos_producto ON movimientos_stock(producto_id);
      CREATE INDEX idx_movimientos_creado_en ON movimientos_stock(creado_en);
      -- Un ingreso solo puede revertirse una vez.
      CREATE UNIQUE INDEX idx_movimientos_revertido
        ON movimientos_stock(movimiento_revertido_id) WHERE movimiento_revertido_id IS NOT NULL;
      CREATE INDEX idx_movimientos_corregido
        ON movimientos_stock(movimiento_corregido_id) WHERE movimiento_corregido_id IS NOT NULL;

      INSERT INTO permisos (id, clave, descripcion) VALUES
        (13, 'inventario.corregir', 'Corregir la cantidad de ingresos de stock');

      INSERT INTO rol_permisos (rol_id, permiso_id) VALUES (1, 13);
    `,
  },
  {
    // Sprint 3 (HU006, HU007, HU008) y bloqueo de la identidad del cliente con
    // ventas. Solo AGREGA columnas y tablas: no reconstruye ni borra nada.
    //
    // 1. Cada venta guarda una copia de la identidad del cliente (documento y
    //    nombre) tal como estaba al registrarla. Las ventas existentes se
    //    completan con los datos actuales de su cliente, que es la mejor
    //    información disponible (antes no se guardaba esta copia).
    // 2. Comprobantes SIMULADOS (boleta y factura): no se envían a SUNAT, PSE
    //    ni OSE. La serie empieza con «S» para que la numeración no se confunda
    //    con la oficial (las series reales de SUNAT empiezan con B o F).
    // 3. Historial de respuestas del validador (hoy, solo el simulador).
    version: 6,
    nombre: 'sprint3_comprobantes_simulados',
    antes: (db) => db.prepare('SELECT count(*) AS n FROM ventas').get(),
    despues: (db, previo) => {
      const actual = db.prepare('SELECT count(*) AS n FROM ventas').get();
      if (JSON.stringify(actual) !== JSON.stringify(previo)) throw new Error('Cambió el número de ventas; migración cancelada.');
      const sinCopia = db
        .prepare('SELECT count(*) AS n FROM ventas WHERE cliente_numero_documento IS NULL OR cliente_nombre IS NULL')
        .get() as { n: number };
      if (sinCopia.n > 0) throw new Error('Hay ventas sin copia de los datos del cliente; migración cancelada.');
    },
    sql: `
      ALTER TABLE ventas ADD COLUMN cliente_tipo_documento TEXT;
      ALTER TABLE ventas ADD COLUMN cliente_numero_documento TEXT;
      ALTER TABLE ventas ADD COLUMN cliente_nombre TEXT;

      UPDATE ventas
         SET cliente_tipo_documento   = (SELECT c.tipo_documento   FROM clientes c WHERE c.id = ventas.cliente_id),
             cliente_numero_documento = (SELECT c.numero_documento FROM clientes c WHERE c.id = ventas.cliente_id),
             cliente_nombre           = (SELECT c.nombre           FROM clientes c WHERE c.id = ventas.cliente_id);

      CREATE TABLE comprobantes (
        id                       INTEGER PRIMARY KEY AUTOINCREMENT,
        venta_id                 INTEGER NOT NULL REFERENCES ventas(id),
        tipo                     TEXT NOT NULL CHECK (tipo IN ('boleta', 'factura')),
        -- Numeración interna de simulación (no es numeración oficial de SUNAT).
        serie                    TEXT NOT NULL CHECK (serie LIKE 'S%'),
        correlativo              INTEGER NOT NULL CHECK (correlativo > 0),
        -- pendiente: generado y aún sin respuesta; enviando: consulta en curso;
        -- error: falló la comunicación (se puede reintentar).
        estado                   TEXT NOT NULL DEFAULT 'pendiente'
                                 CHECK (estado IN ('pendiente', 'enviando', 'aceptado', 'rechazado', 'error')),
        motivo_estado            TEXT,
        respondido_en            TEXT,
        enviando_desde           TEXT,
        -- Copia de los datos del emisor y del cliente al generar el comprobante.
        emisor_ruc               TEXT NOT NULL,
        emisor_razon_social      TEXT NOT NULL,
        emisor_direccion         TEXT NOT NULL,
        cliente_tipo_documento   TEXT NOT NULL CHECK (cliente_tipo_documento IN ('DNI', 'RUC')),
        cliente_numero_documento TEXT NOT NULL,
        cliente_nombre           TEXT NOT NULL,
        cliente_direccion        TEXT,
        moneda                   TEXT NOT NULL DEFAULT 'PEN',
        valor_venta_centimos     INTEGER NOT NULL CHECK (valor_venta_centimos >= 0),
        igv_centimos             INTEGER NOT NULL CHECK (igv_centimos >= 0),
        total_centimos           INTEGER NOT NULL CHECK (total_centimos > 0),
        -- Siempre 1 en este sprint: ninguna respuesta tiene validez tributaria.
        simulado                 INTEGER NOT NULL DEFAULT 1 CHECK (simulado IN (0, 1)),
        usuario_id               INTEGER NOT NULL REFERENCES usuarios(id),
        -- Si reemplaza a un comprobante rechazado de la misma venta.
        reemplaza_id             INTEGER REFERENCES comprobantes(id),
        creado_en                TEXT NOT NULL DEFAULT (datetime('now')),
        actualizado_en           TEXT,
        UNIQUE (serie, correlativo),
        CHECK (valor_venta_centimos + igv_centimos = total_centimos),
        CHECK (tipo <> 'factura' OR (cliente_tipo_documento = 'RUC' AND length(cliente_numero_documento) = 11)),
        CHECK (estado NOT IN ('aceptado', 'rechazado') OR respondido_en IS NOT NULL),
        CHECK (estado <> 'rechazado' OR motivo_estado IS NOT NULL)
      );
      -- Una venta tiene como máximo un comprobante vigente (no rechazado): no se
      -- emiten dos comprobantes para la misma venta. Tras un rechazo se puede
      -- generar un reemplazo.
      CREATE UNIQUE INDEX idx_comprobantes_venta_vigente ON comprobantes(venta_id) WHERE estado <> 'rechazado';
      CREATE INDEX idx_comprobantes_venta ON comprobantes(venta_id);
      CREATE INDEX idx_comprobantes_estado ON comprobantes(estado);

      -- Cada consulta al validador y su respuesta. No se guardan CDR ni
      -- constancias: el simulador no las produce y no se inventan.
      CREATE TABLE comprobante_validaciones (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        comprobante_id INTEGER NOT NULL REFERENCES comprobantes(id),
        resultado      TEXT NOT NULL CHECK (resultado IN ('aceptado', 'rechazado', 'error')),
        motivo         TEXT,
        escenario      TEXT NOT NULL,
        proveedor      TEXT NOT NULL,
        simulado       INTEGER NOT NULL CHECK (simulado IN (0, 1)),
        usuario_id     INTEGER NOT NULL REFERENCES usuarios(id),
        creado_en      TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX idx_validaciones_comprobante ON comprobante_validaciones(comprobante_id);

      INSERT INTO permisos (id, clave, descripcion) VALUES
        (14, 'comprobantes.emitir',  'Generar y consultar boletas y facturas (simuladas)'),
        (15, 'comprobantes.validar', 'Validar comprobantes con el simulador');

      -- Generan comprobantes quienes registran ventas; solo el administrador valida.
      INSERT INTO rol_permisos (rol_id, permiso_id) VALUES
        (1, 14), (2, 14),
        (1, 15);
    `,
  },
  {
    // Sprint 3: emisión real de boletas y facturas con APISUNAT (apisunat.pe),
    // SOLO en su ambiente de pruebas (sandbox). Reemplaza al simulador local.
    //
    // `comprobantes` se reconstruye porque sus CHECK (serie «S…», estados) no
    // admiten las series B/F ni el estado `sin_respuesta`. Se sigue el mismo
    // procedimiento de las migraciones 4 y 5: tabla nueva, se COPIAN todas las
    // filas con el mismo id (los comprobantes simulados se conservan, marcados
    // con proveedor «simulador-local»), se reemplaza la anterior y se verifica
    // la copia. `comprobante_validaciones` (historial del simulador) no se toca.
    //
    // Se agrega `comprobante_envios`: cada llamada a APISUNAT (emisión o
    // consulta) con su respuesta, para auditoría. Nunca se guardan credenciales.
    version: 7,
    nombre: 'sprint3_emision_apisunat_pruebas',
    sinClavesForaneas: true,
    antes: (db) => resumenComprobantes(db),
    despues: (db, previo) => {
      if (JSON.stringify(resumenComprobantes(db)) !== JSON.stringify(previo)) {
        throw new Error('La copia de comprobantes no coincide con el original; migración cancelada.');
      }
      const fallas = db.pragma('foreign_key_check') as unknown[];
      if (fallas.length > 0) throw new Error('La migración dejó referencias no válidas; migración cancelada.');
    },
    sql: `
      CREATE TABLE comprobantes_v7 (
        id                       INTEGER PRIMARY KEY AUTOINCREMENT,
        venta_id                 INTEGER NOT NULL REFERENCES ventas(id),
        tipo                     TEXT NOT NULL CHECK (tipo IN ('boleta', 'factura')),
        -- simulador-local: comprobantes anteriores del simulador (solo historial).
        -- apisunat: emitidos con APISUNAT en su ambiente de pruebas.
        proveedor                TEXT NOT NULL CHECK (proveedor IN ('simulador-local', 'apisunat')),
        -- Solo se admite el ambiente de pruebas: no se emite en producción.
        ambiente                 TEXT CHECK (ambiente IS NULL OR ambiente = 'pruebas'),
        serie                    TEXT NOT NULL,
        correlativo              INTEGER NOT NULL CHECK (correlativo > 0),
        -- enviando: solicitud en curso; pendiente / aceptado / rechazado: estado
        -- que devolvió APISUNAT; error: APISUNAT no procesó la solicitud
        -- (success = false); sin_respuesta: se cortó la comunicación y no se sabe
        -- si APISUNAT la recibió (se consulta antes de volver a enviar).
        estado                   TEXT NOT NULL DEFAULT 'pendiente'
                                 CHECK (estado IN ('pendiente', 'enviando', 'aceptado', 'rechazado', 'error', 'sin_respuesta')),
        motivo_estado            TEXT,
        respondido_en            TEXT,
        enviando_desde           TEXT,
        emisor_ruc               TEXT NOT NULL,
        emisor_razon_social      TEXT NOT NULL,
        emisor_direccion         TEXT NOT NULL,
        cliente_tipo_documento   TEXT NOT NULL CHECK (cliente_tipo_documento IN ('DNI', 'RUC')),
        cliente_numero_documento TEXT NOT NULL,
        cliente_nombre           TEXT NOT NULL,
        cliente_direccion        TEXT,
        moneda                   TEXT NOT NULL DEFAULT 'PEN',
        valor_venta_centimos     INTEGER NOT NULL CHECK (valor_venta_centimos >= 0),
        igv_centimos             INTEGER NOT NULL CHECK (igv_centimos >= 0),
        total_centimos           INTEGER NOT NULL CHECK (total_centimos > 0),
        simulado                 INTEGER NOT NULL DEFAULT 1 CHECK (simulado IN (0, 1)),
        usuario_id               INTEGER NOT NULL REFERENCES usuarios(id),
        reemplaza_id             INTEGER REFERENCES comprobantes(id),
        creado_en                TEXT NOT NULL DEFAULT (datetime('now')),
        actualizado_en           TEXT,
        -- Datos de APISUNAT (NULL en los comprobantes del simulador).
        fecha_emision            TEXT,
        hora_emision             TEXT,
        -- Cuerpo JSON enviado a APISUNAT (no contiene credenciales). Se reenvía
        -- idéntico si hay que reintentar tras perder la respuesta.
        solicitud_json           TEXT,
        estado_proveedor         TEXT,
        mensaje_proveedor        TEXT,
        hash                     TEXT,
        xml_url                  TEXT,
        cdr_url                  TEXT,
        pdf_json                 TEXT,
        intentos_envio           INTEGER NOT NULL DEFAULT 0,
        consultado_en            TEXT,
        UNIQUE (serie, correlativo),
        CHECK (valor_venta_centimos + igv_centimos = total_centimos),
        CHECK (tipo <> 'factura' OR (cliente_tipo_documento = 'RUC' AND length(cliente_numero_documento) = 11)),
        CHECK (estado NOT IN ('aceptado', 'rechazado') OR respondido_en IS NOT NULL),
        CHECK (estado <> 'rechazado' OR motivo_estado IS NOT NULL),
        CHECK (
          (proveedor = 'simulador-local' AND simulado = 1 AND ambiente IS NULL AND serie LIKE 'S%'
            AND estado <> 'sin_respuesta')
          OR
          (proveedor = 'apisunat' AND simulado = 0 AND ambiente = 'pruebas' AND length(serie) = 4
            AND ((tipo = 'boleta' AND substr(serie, 1, 1) = 'B') OR (tipo = 'factura' AND substr(serie, 1, 1) = 'F'))
            AND solicitud_json IS NOT NULL AND fecha_emision IS NOT NULL)
        )
      );

      INSERT INTO comprobantes_v7
        (id, venta_id, tipo, proveedor, ambiente, serie, correlativo, estado, motivo_estado, respondido_en,
         enviando_desde, emisor_ruc, emisor_razon_social, emisor_direccion, cliente_tipo_documento,
         cliente_numero_documento, cliente_nombre, cliente_direccion, moneda, valor_venta_centimos, igv_centimos,
         total_centimos, simulado, usuario_id, reemplaza_id, creado_en, actualizado_en)
      SELECT id, venta_id, tipo, 'simulador-local', NULL, serie, correlativo, estado, motivo_estado, respondido_en,
             enviando_desde, emisor_ruc, emisor_razon_social, emisor_direccion, cliente_tipo_documento,
             cliente_numero_documento, cliente_nombre, cliente_direccion, moneda, valor_venta_centimos, igv_centimos,
             total_centimos, simulado, usuario_id, reemplaza_id, creado_en, actualizado_en
        FROM comprobantes;

      DROP TABLE comprobantes;
      ALTER TABLE comprobantes_v7 RENAME TO comprobantes;

      -- Una venta tiene como máximo un comprobante de APISUNAT en curso o
      -- válido. Tras un rechazo o un error de solicitud se puede emitir otro
      -- (con un número nuevo). Los comprobantes del simulador no cuentan.
      CREATE UNIQUE INDEX idx_comprobantes_venta_vigente ON comprobantes(venta_id)
        WHERE proveedor = 'apisunat' AND estado IN ('enviando', 'pendiente', 'aceptado', 'sin_respuesta');
      CREATE INDEX idx_comprobantes_venta ON comprobantes(venta_id);
      CREATE INDEX idx_comprobantes_estado ON comprobantes(estado);

      CREATE TABLE comprobante_envios (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        comprobante_id   INTEGER NOT NULL REFERENCES comprobantes(id),
        operacion        TEXT NOT NULL CHECK (operacion IN ('emision', 'consulta')),
        -- Código HTTP recibido; NULL si no hubo respuesta (tiempo agotado o sin conexión).
        http_estado      INTEGER,
        -- Lo que se concluyó de la respuesta. no_registrado: la consulta indicó
        -- que APISUNAT no tiene el comprobante.
        resultado        TEXT NOT NULL
                         CHECK (resultado IN ('pendiente', 'aceptado', 'rechazado', 'error', 'sin_respuesta', 'no_registrado')),
        estado_proveedor TEXT,
        mensaje          TEXT,
        -- Respuesta tal como llegó (recortada), sin credenciales.
        respuesta_json   TEXT,
        duracion_ms      INTEGER,
        usuario_id       INTEGER NOT NULL REFERENCES usuarios(id),
        creado_en        TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX idx_envios_comprobante ON comprobante_envios(comprobante_id);

      UPDATE permisos SET descripcion = 'Emitir y consultar boletas y facturas electrónicas (APISUNAT, ambiente de pruebas)'
       WHERE clave = 'comprobantes.emitir';
      UPDATE permisos SET descripcion = 'Revisar la validación y el detalle técnico de los comprobantes electrónicos'
       WHERE clave = 'comprobantes.validar';
    `,
  },
  {
    // Sprint 4: anulación de comprobantes (HU0015) y auditoría (HU0020).
    // Solo AGREGA tablas, índices, disparadores y permisos: no reconstruye,
    // modifica ni borra ninguna fila existente.
    //
    // 1. `comprobante_anulaciones`: cada solicitud de anulación enviada a
    //    APISUNAT (ambiente de pruebas) con su motivo, usuario, estado y la
    //    última respuesta. `anulacion_envios`: cada llamada (envío o
    //    verificación) con la respuesta tal como llegó, sin credenciales.
    //    La venta, el pago, el stock y el comprobante original no se tocan.
    // 2. `auditoria`: registro de operaciones por usuario. Es de solo
    //    inserción: dos disparadores impiden modificar o borrar sus filas.
    //    Se completa con las operaciones ya registradas (ventas, movimientos
    //    de stock y comprobantes), copiando su usuario y fecha, con origen
    //    «historial» para distinguirlas de las que se registran desde ahora.
    version: 8,
    nombre: 'sprint4_anulacion_auditoria',
    antes: (db) => resumenSprint4(db),
    despues: (db, previo) => {
      if (JSON.stringify(resumenSprint4(db)) !== JSON.stringify(previo)) {
        throw new Error('Cambiaron registros existentes; migración cancelada.');
      }
      const { esperado } = db
        .prepare(
          `SELECT (SELECT count(*) FROM ventas)
                + (SELECT count(*) FROM movimientos_stock WHERE tipo <> 'venta')
                + (SELECT count(*) FROM comprobantes) AS esperado`,
        )
        .get() as { esperado: number };
      const { copiados } = db.prepare('SELECT count(*) AS copiados FROM auditoria').get() as { copiados: number };
      if (copiados !== esperado) throw new Error('El historial de auditoría no quedó completo; migración cancelada.');
      const fallas = db.pragma('foreign_key_check') as unknown[];
      if (fallas.length > 0) throw new Error('La migración dejó referencias no válidas; migración cancelada.');
    },
    sql: `
      CREATE TABLE comprobante_anulaciones (
        id                INTEGER PRIMARY KEY AUTOINCREMENT,
        comprobante_id    INTEGER NOT NULL REFERENCES comprobantes(id),
        -- comunicacion_baja: factura (POST /api/v3/voided).
        -- resumen_diario: boleta (POST /api/v3/daily-summary).
        mecanismo         TEXT NOT NULL CHECK (mecanismo IN ('comunicacion_baja', 'resumen_diario')),
        motivo            TEXT NOT NULL CHECK (length(trim(motivo)) > 0),
        -- enviando: en curso; pendiente / aceptada: APISUNAT devolvió PENDIENTE /
        -- ACEPTADO; rechazada: APISUNAT no la procesó o devolvió RECHAZADO (el
        -- comprobante NO queda anulado); sin_respuesta: no se sabe si la recibió.
        estado            TEXT NOT NULL
                          CHECK (estado IN ('enviando', 'pendiente', 'aceptada', 'rechazada', 'sin_respuesta')),
        -- Cuerpo enviado (sin credenciales). Un reintento reenvía exactamente este.
        solicitud_json    TEXT NOT NULL,
        estado_proveedor  TEXT,
        mensaje_proveedor TEXT,
        hash              TEXT,
        xml_url           TEXT,
        cdr_url           TEXT,
        intentos_envio    INTEGER NOT NULL DEFAULT 1 CHECK (intentos_envio > 0),
        enviando_desde    TEXT,
        usuario_id        INTEGER NOT NULL REFERENCES usuarios(id),
        creado_en         TEXT NOT NULL DEFAULT (datetime('now')),
        respondido_en     TEXT,
        actualizado_en    TEXT
      );
      -- Un comprobante tiene como máximo una anulación en curso o aceptada:
      -- no se envían dos anulaciones del mismo comprobante. Tras un rechazo se
      -- puede volver a solicitar.
      CREATE UNIQUE INDEX idx_anulaciones_vigente ON comprobante_anulaciones(comprobante_id)
        WHERE estado <> 'rechazada';
      CREATE INDEX idx_anulaciones_comprobante ON comprobante_anulaciones(comprobante_id);

      CREATE TABLE anulacion_envios (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        anulacion_id     INTEGER NOT NULL REFERENCES comprobante_anulaciones(id),
        -- envio: POST de la anulación. verificacion: consulta del comprobante
        -- (POST /api/v3/status) antes de decidir un reintento.
        operacion        TEXT NOT NULL CHECK (operacion IN ('envio', 'verificacion')),
        http_estado      INTEGER,
        resultado        TEXT NOT NULL
                         CHECK (resultado IN ('pendiente', 'aceptada', 'rechazada', 'sin_respuesta', 'consultado', 'error')),
        estado_proveedor TEXT,
        mensaje          TEXT,
        respuesta_json   TEXT,
        duracion_ms      INTEGER,
        usuario_id       INTEGER NOT NULL REFERENCES usuarios(id),
        creado_en        TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX idx_anulacion_envios_anulacion ON anulacion_envios(anulacion_id);

      CREATE TABLE auditoria (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        usuario_id     INTEGER REFERENCES usuarios(id),
        -- Copia del nombre al momento de la operación.
        usuario_nombre TEXT NOT NULL,
        -- p. ej. venta.registrar, comprobante.emitir, stock.ingreso, comprobante.anular
        accion         TEXT NOT NULL,
        -- Registro afectado: venta, comprobante o producto, y su id.
        entidad        TEXT NOT NULL,
        entidad_id     INTEGER,
        descripcion    TEXT NOT NULL,
        -- Datos de negocio de la operación (nunca contraseñas, tokens ni sesiones).
        detalle_json   TEXT,
        -- sistema: registrada al ocurrir. historial: reconstruida de los registros
        -- existentes al crear esta tabla.
        origen         TEXT NOT NULL DEFAULT 'sistema' CHECK (origen IN ('sistema', 'historial')),
        creado_en      TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX idx_auditoria_creado_en ON auditoria(creado_en);
      CREATE INDEX idx_auditoria_usuario ON auditoria(usuario_id);
      CREATE INDEX idx_auditoria_entidad ON auditoria(entidad, entidad_id);

      -- La auditoría no se sobrescribe ni se borra.
      CREATE TRIGGER auditoria_sin_modificar BEFORE UPDATE ON auditoria
      BEGIN SELECT RAISE(ABORT, 'Los registros de auditoría no se pueden modificar.'); END;
      CREATE TRIGGER auditoria_sin_borrar BEFORE DELETE ON auditoria
      BEGIN SELECT RAISE(ABORT, 'Los registros de auditoría no se pueden borrar.'); END;

      -- Historial: operaciones ya registradas antes de esta migración, con su
      -- usuario y fecha originales.
      INSERT INTO auditoria (usuario_id, usuario_nombre, accion, entidad, entidad_id, descripcion, origen, creado_en)
      SELECT usuario_id, usuario_nombre, accion, entidad, entidad_id, descripcion, 'historial', creado_en FROM (
        SELECT v.usuario_id, u.nombre AS usuario_nombre, 'venta.registrar' AS accion, 'venta' AS entidad,
               v.id AS entidad_id,
               'Venta N.° ' || v.id || ' registrada · total S/ ' || printf('%.2f', v.total_centimos / 100.0) ||
               ' · ' || coalesce(v.cliente_tipo_documento || ' ' || v.cliente_numero_documento || ' ', '') ||
               coalesce(v.cliente_nombre, '') AS descripcion,
               v.creada_en AS creado_en
          FROM ventas v JOIN usuarios u ON u.id = v.usuario_id
        UNION ALL
        SELECT m.usuario_id, u.nombre,
               CASE m.tipo WHEN 'ingreso' THEN 'stock.ingreso' WHEN 'reversion' THEN 'stock.reversion'
                           ELSE 'stock.correccion' END,
               'producto', m.producto_id,
               CASE m.tipo WHEN 'ingreso' THEN 'Ingreso de stock' WHEN 'reversion' THEN 'Reversión de ingreso'
                           ELSE 'Corrección de ingreso' END ||
               ' N.° ' || m.id || ' · ' || p.sku || ' ' || p.nombre || ' · stock ' || m.stock_anterior ||
               ' → ' || m.stock_resultante || ' · motivo: ' || m.motivo,
               m.creado_en
          FROM movimientos_stock m JOIN usuarios u ON u.id = m.usuario_id JOIN productos p ON p.id = m.producto_id
         WHERE m.tipo <> 'venta'
        UNION ALL
        SELECT k.usuario_id, u.nombre,
               CASE k.proveedor WHEN 'apisunat' THEN 'comprobante.emitir' ELSE 'comprobante.simulador' END,
               'comprobante', k.id,
               CASE k.proveedor WHEN 'apisunat' THEN 'Comprobante ' || k.serie || '-' || k.correlativo ||
                                                     ' enviado a APISUNAT (pruebas) · venta N.° ' || k.venta_id ||
                                                     ' · estado actual: ' || k.estado
                                ELSE 'Comprobante ' || k.serie || '-' || k.correlativo ||
                                     ' generado con el simulador anterior · venta N.° ' || k.venta_id END,
               k.creado_en
          FROM comprobantes k JOIN usuarios u ON u.id = k.usuario_id
      ) ORDER BY creado_en, accion, entidad_id;

      INSERT INTO permisos (id, clave, descripcion) VALUES
        (16, 'comprobantes.anular',  'Solicitar la anulación de comprobantes electrónicos (APISUNAT, ambiente de pruebas)'),
        (17, 'auditoria.consultar',  'Consultar el registro de operaciones de los usuarios');

      INSERT INTO rol_permisos (rol_id, permiso_id) VALUES (1, 16), (1, 17);
    `,
  },
  {
    version: 9,
    nombre: 'detalles_adicionales_en_ventas',
    antes: (db) => resumenSprint4(db),
    despues: (db, previo) => {
      if (JSON.stringify(resumenSprint4(db)) !== JSON.stringify(previo)) {
        throw new Error('La migración 9 modificó datos existentes: se canceló por seguridad.');
      }
    },
    sql: `
      ALTER TABLE ventas ADD COLUMN detalles_adicionales TEXT;

      CREATE TABLE venta_detalles_adicionales_historial (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        venta_id       INTEGER NOT NULL REFERENCES ventas(id),
        valor_anterior TEXT,
        valor_nuevo    TEXT,
        usuario_id     INTEGER NOT NULL REFERENCES usuarios(id),
        usuario_nombre TEXT NOT NULL,
        creado_en      TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX idx_venta_detalles_hist_venta ON venta_detalles_adicionales_historial(venta_id);

      CREATE TRIGGER venta_detalles_hist_sin_modificar BEFORE UPDATE ON venta_detalles_adicionales_historial
      BEGIN SELECT RAISE(ABORT, 'El historial de detalles adicionales no se puede modificar.'); END;
      CREATE TRIGGER venta_detalles_hist_sin_borrar BEFORE DELETE ON venta_detalles_adicionales_historial
      BEGIN SELECT RAISE(ABORT, 'El historial de detalles adicionales no se puede borrar.'); END;
    `,
  },
];

/** Filas y sumas de control de las tablas existentes (para verificar que la migración 8 no las cambia). */
function resumenSprint4(db: Database.Database): unknown {
  return db
    .prepare(
      `SELECT (SELECT count(*) || ':' || coalesce(sum(total_centimos), 0) FROM ventas) AS ventas,
              (SELECT count(*) || ':' || coalesce(sum(cantidad), 0) FROM venta_detalles) AS detalles,
              (SELECT count(*) || ':' || coalesce(sum(stock_resultante), 0) FROM movimientos_stock) AS movimientos,
              (SELECT count(*) || ':' || coalesce(sum(stock), 0) FROM productos) AS productos,
              (SELECT count(*) || ':' || group_concat(estado) FROM (SELECT estado FROM comprobantes ORDER BY id)) AS comprobantes,
              (SELECT count(*) FROM comprobante_envios) AS envios,
              (SELECT count(*) FROM clientes) AS clientes`,
    )
    .get();
}

/** Filas y sumas de control de `comprobantes` (para verificar la copia de la migración 7). */
function resumenComprobantes(db: Database.Database): unknown {
  return db
    .prepare(
      `SELECT count(*) AS filas, coalesce(sum(id), 0) AS ids, coalesce(sum(venta_id), 0) AS ventas,
              coalesce(sum(correlativo), 0) AS correlativos, coalesce(sum(total_centimos), 0) AS totales,
              coalesce(sum(reemplaza_id), 0) AS reemplazos, group_concat(estado) AS estados,
              (SELECT count(*) FROM comprobante_validaciones) AS validaciones
         FROM (SELECT * FROM comprobantes ORDER BY id)`,
    )
    .get();
}

/** Sumas de control de las referencias entre movimientos (para verificar la copia de la migración 5). */
function resumenReferencias(db: Database.Database): unknown {
  return db
    .prepare(
      `SELECT coalesce(sum(movimiento_revertido_id), 0) AS revertidos, coalesce(sum(venta_id), 0) AS ventas,
              coalesce(sum(usuario_id), 0) AS usuarios, coalesce(sum(producto_id), 0) AS productos,
              coalesce(sum(stock_anterior), 0) AS anteriores, count(DISTINCT tipo) AS tipos
         FROM movimientos_stock`,
    )
    .get();
}

/** Cantidad de filas y sumas de control de `movimientos_stock`, para verificar la copia. */
function resumenMovimientos(db: Database.Database): unknown {
  return db
    .prepare(
      `SELECT count(*) AS filas, coalesce(sum(id), 0) AS ids, coalesce(sum(cantidad), 0) AS cantidades,
              coalesce(sum(stock_resultante), 0) AS resultantes, coalesce(max(id), 0) AS ultimo
         FROM movimientos_stock`,
    )
    .get();
}

/**
 * Aplica las migraciones que aún no se hayan ejecutado. Es seguro llamarla en
 * cada arranque: las migraciones ya aplicadas se omiten y los datos se conservan.
 */
export function aplicarMigraciones(db: Database.Database): number[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS migraciones (
      version     INTEGER PRIMARY KEY,
      nombre      TEXT NOT NULL,
      aplicada_en TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  const aplicadas = new Set(
    db.prepare('SELECT version FROM migraciones').all().map((f) => (f as { version: number }).version),
  );
  const registrar = db.prepare('INSERT INTO migraciones (version, nombre) VALUES (?, ?)');
  const nuevas: number[] = [];

  for (const migracion of MIGRACIONES) {
    if (aplicadas.has(migracion.version)) continue;
    // PRAGMA foreign_keys no tiene efecto dentro de una transacción: se cambia
    // antes de abrirla y se restablece al terminar, aunque la migración falle.
    const clavesActivas = db.pragma('foreign_keys', { simple: true }) === 1;
    if (migracion.sinClavesForaneas && clavesActivas) db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        const previo = migracion.antes?.(db);
        db.exec(migracion.sql);
        migracion.despues?.(db, previo);
        registrar.run(migracion.version, migracion.nombre);
      })();
    } finally {
      if (migracion.sinClavesForaneas && clavesActivas) db.pragma('foreign_keys = ON');
    }
    nuevas.push(migracion.version);
  }
  return nuevas;
}
