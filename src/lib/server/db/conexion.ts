import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { aplicarMigraciones } from './migraciones.ts';

/**
 * Ruta del archivo SQLite. Por defecto `data/sif-print.db` dentro de la carpeta
 * desde la que se inicia la aplicación; se puede cambiar con SIF_DB_PATH.
 */
export function rutaBaseDatos(): string {
  return path.resolve(process.env.SIF_DB_PATH ?? path.join('data', 'sif-print.db'));
}

// Se guarda en globalThis para reutilizar la misma conexión cuando el servidor
// de desarrollo recarga los módulos.
const global = globalThis as typeof globalThis & { __sifPrintDb?: Database.Database };

/**
 * Devuelve la conexión única a la base de datos. La primera vez crea el archivo
 * si no existe y aplica las migraciones pendientes; nunca borra datos existentes.
 */
export function obtenerDb(): Database.Database {
  if (!global.__sifPrintDb) {
    const ruta = rutaBaseDatos();
    mkdirSync(path.dirname(ruta), { recursive: true });
    const db = new Database(ruta);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    aplicarMigraciones(db);
    global.__sifPrintDb = db;
  }
  return global.__sifPrintDb;
}

/**
 * Convierte el texto de una búsqueda en un patrón «contiene» para LIKE. Los
 * comodines que escriba el usuario se toman como texto literal; la consulta
 * debe usar `LIKE ? ESCAPE '\'`.
 */
export function patronContiene(texto: string): string {
  return `%${texto.replace(/[\\%_]/g, '\\$&')}%`;
}

/** Indica si un error proviene de una restricción UNIQUE o PRIMARY KEY de SQLite. */
export function esConflictoUnico(error: unknown): boolean {
  const codigo = (error as { code?: unknown } | null)?.code;
  return codigo === 'SQLITE_CONSTRAINT_UNIQUE' || codigo === 'SQLITE_CONSTRAINT_PRIMARYKEY';
}

/** Se lanza cuando un valor que debe ser único ya existe en la base de datos. */
export class ErrorDuplicado extends Error {
  campo: string;

  constructor(campo: string) {
    super(`Valor duplicado en ${campo}`);
    this.name = 'ErrorDuplicado';
    this.campo = campo;
  }
}
