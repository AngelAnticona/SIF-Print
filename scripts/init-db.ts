// Inicializa la base de datos: crea el archivo si no existe, aplica las
// migraciones pendientes y agrega las cuentas de demostración que falten.
// Es seguro ejecutarlo varias veces: no borra ni sobrescribe datos existentes.
//
// Uso: npm run db:init

import { crearHashPassword } from '../src/lib/server/auth/password.ts';
import { obtenerDb, rutaBaseDatos } from '../src/lib/server/db/conexion.ts';

// Cuentas de DEMOSTRACIÓN con contraseñas ficticias (documentadas en el README).
// Desactívalas o elimínalas antes de usar el sistema con datos reales.
const CUENTAS_DEMO = [
  { nombre: 'Ana Administradora', correo: 'admin@sifprint.test', password: 'Admin123!', rol: 'administrador', activo: 1 },
  { nombre: 'Víctor Vendedor', correo: 'vendedor@sifprint.test', password: 'Vendedor123!', rol: 'vendedor', activo: 1 },
  { nombre: 'Iván Inactivo', correo: 'inactivo@sifprint.test', password: 'Inactivo123!', rol: 'vendedor', activo: 0 },
];

const db = obtenerDb();
console.log(`Base de datos: ${rutaBaseDatos()}`);
console.log('Esquema al día (migraciones aplicadas).');

const existe = db.prepare('SELECT 1 FROM usuarios WHERE correo = ?');
const insertar = db.prepare(
  `INSERT INTO usuarios (nombre, correo, password_hash, rol_id, activo)
   VALUES (?, ?, ?, (SELECT id FROM roles WHERE clave = ?), ?)`,
);

for (const cuenta of CUENTAS_DEMO) {
  if (existe.get(cuenta.correo)) {
    console.log(`- ${cuenta.correo}: ya existe, no se modifica.`);
    continue;
  }
  insertar.run(cuenta.nombre, cuenta.correo, await crearHashPassword(cuenta.password), cuenta.rol, cuenta.activo);
  console.log(`- ${cuenta.correo}: creada (${cuenta.rol}${cuenta.activo ? '' : ', inactiva'}).`);
}

db.close();
console.log('Listo.');
