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
const global = globalThis as typeof globalThis & {
  __sifPrintDb?: Database.Database;
  __sifPrintFunciones?: Database.Database;
};

/**
 * Funciones SQL propias. `minusculas(texto)` pasa el texto a minúsculas también
 * con tildes y eñes (el LIKE de SQLite solo ignora mayúsculas en letras ASCII),
 * para buscar sin distinguir mayúsculas de minúsculas.
 */
function registrarFunciones(db: Database.Database): void {
  db.function('minusculas', { deterministic: true }, (valor: unknown) =>
    typeof valor === 'string' ? valor.toLocaleLowerCase('es') : valor,
  );
}

/**
 * true cuando ESTA versión del módulo ya revisó las migraciones. Es una variable
 * de módulo (no de globalThis): si el servidor de desarrollo recarga el código
 * con migraciones nuevas, se vuelve a revisar sobre la conexión ya abierta.
 * Antes solo se revisaban al abrir la conexión, y un servidor abierto podía
 * quedar con el código nuevo sobre el esquema anterior.
 */
let migracionesRevisadas = false;

/**
 * Devuelve la conexión única a la base de datos. Crea el archivo si no existe y
 * aplica las migraciones pendientes (las ya aplicadas se omiten); nunca borra
 * datos existentes.
 */
export function obtenerDb(): Database.Database {
  if (!global.__sifPrintDb) {
    const ruta = rutaBaseDatos();
    mkdirSync(path.dirname(ruta), { recursive: true });
    const db = new Database(ruta);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    global.__sifPrintDb = db;
  }
  if (!migracionesRevisadas) {
    aplicarMigraciones(global.__sifPrintDb);
    migracionesRevisadas = true;
  }
  // También se registran en una conexión ya abierta por el servidor de desarrollo.
  if (global.__sifPrintFunciones !== global.__sifPrintDb) {
    registrarFunciones(global.__sifPrintDb);
    global.__sifPrintFunciones = global.__sifPrintDb;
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

/** Se lanza cuando el registro que se quiere usar o modificar ya no existe. */
export class ErrorNoEncontrado extends Error {
  entidad: string;

  constructor(entidad: string) {
    super(`No se encontró ${entidad}`);
    this.name = 'ErrorNoEncontrado';
    this.entidad = entidad;
  }
}
