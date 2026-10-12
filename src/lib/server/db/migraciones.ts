import type Database from 'better-sqlite3';

interface Migracion {
  version: number;
  nombre: string;
  sql: string;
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
];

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
    db.transaction(() => {
      db.exec(migracion.sql);
      registrar.run(migracion.version, migracion.nombre);
    })();
    nuevas.push(migracion.version);
  }
  return nuevas;
}
