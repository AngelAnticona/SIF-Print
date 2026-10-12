// Crea una copia de seguridad consistente de la base de datos en `respaldos/`.
// Usa la API de respaldo en línea de SQLite, por lo que puede ejecutarse con la
// aplicación en marcha.
//
// Uso: npm run db:backup

import Database from 'better-sqlite3';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { rutaBaseDatos } from '../src/lib/server/db/conexion.ts';

const origen = rutaBaseDatos();
if (!existsSync(origen)) {
  console.error(`No existe la base de datos en ${origen}. Ejecuta primero: npm run db:init`);
  process.exit(1);
}

const carpeta = path.resolve('respaldos');
mkdirSync(carpeta, { recursive: true });
// Fecha y hora locales: AAAAMMDD-HHMMSS.
const ahora = new Date();
const dos = (n: number) => String(n).padStart(2, '0');
const marca =
  `${ahora.getFullYear()}${dos(ahora.getMonth() + 1)}${dos(ahora.getDate())}` +
  `-${dos(ahora.getHours())}${dos(ahora.getMinutes())}${dos(ahora.getSeconds())}`;
const destino = path.join(carpeta, `sif-print-${marca}.db`);

const db = new Database(origen, { fileMustExist: true });
await db.backup(destino);
db.close();
console.log(`Copia de seguridad creada: ${destino}`);
