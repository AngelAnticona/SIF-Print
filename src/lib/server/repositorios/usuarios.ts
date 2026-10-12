import { ErrorDuplicado, esConflictoUnico, obtenerDb } from '../db/conexion.ts';
import type { Rol, Usuario } from '../../tipos.ts';

interface FilaUsuario {
  id: number;
  nombre: string;
  correo: string;
  rol_id: number;
  rol_nombre: string;
  activo: number;
  creado_en: string;
}

const CONSULTA = `
  SELECT u.id, u.nombre, u.correo, u.rol_id, r.nombre AS rol_nombre, u.activo, u.creado_en
    FROM usuarios u
    JOIN roles r ON r.id = u.rol_id`;

function aUsuario(fila: FilaUsuario): Usuario {
  return {
    id: fila.id,
    nombre: fila.nombre,
    correo: fila.correo,
    rolId: fila.rol_id,
    rolNombre: fila.rol_nombre,
    activo: fila.activo === 1,
    creadoEn: fila.creado_en,
  };
}

export function listarRoles(): Rol[] {
  return obtenerDb().prepare('SELECT id, clave, nombre FROM roles ORDER BY id').all() as Rol[];
}

export function listarUsuarios(): Usuario[] {
  return (obtenerDb().prepare(`${CONSULTA} ORDER BY u.nombre COLLATE NOCASE`).all() as FilaUsuario[]).map(aUsuario);
}

export function obtenerUsuario(id: number): Usuario | null {
  const fila = obtenerDb().prepare(`${CONSULTA} WHERE u.id = ?`).get(id) as FilaUsuario | undefined;
  return fila ? aUsuario(fila) : null;
}

/** Datos necesarios para iniciar sesión (incluye el hash de la contraseña). */
export interface CredencialesUsuario {
  id: number;
  passwordHash: string;
  activo: boolean;
  rutaInicio: string;
}

export function buscarCredencialesPorCorreo(correo: string): CredencialesUsuario | null {
  const fila = obtenerDb()
    .prepare(
      `SELECT u.id, u.password_hash, u.activo, r.ruta_inicio
         FROM usuarios u
         JOIN roles r ON r.id = u.rol_id
        WHERE u.correo = ?`,
    )
    .get(correo) as { id: number; password_hash: string; activo: number; ruta_inicio: string } | undefined;
  return fila
    ? { id: fila.id, passwordHash: fila.password_hash, activo: fila.activo === 1, rutaInicio: fila.ruta_inicio }
    : null;
}

/** Crea la cuenta. Lanza ErrorDuplicado si el correo ya está en uso. */
export function crearUsuario(datos: { nombre: string; correo: string; passwordHash: string; rolId: number }): Usuario {
  try {
    const { lastInsertRowid } = obtenerDb()
      .prepare('INSERT INTO usuarios (nombre, correo, password_hash, rol_id) VALUES (?, ?, ?, ?)')
      .run(datos.nombre, datos.correo, datos.passwordHash, datos.rolId);
    return obtenerUsuario(Number(lastInsertRowid))!;
  } catch (error) {
    if (esConflictoUnico(error)) throw new ErrorDuplicado('correo');
    throw error;
  }
}

/** Actualiza nombre, rol y estado. Al desactivar la cuenta se cierran sus sesiones. */
export function actualizarUsuario(id: number, datos: { nombre: string; rolId: number; activo: boolean }): Usuario | null {
  const db = obtenerDb();
  db.transaction(() => {
    db.prepare(
      `UPDATE usuarios SET nombre = ?, rol_id = ?, activo = ?, actualizado_en = datetime('now') WHERE id = ?`,
    ).run(datos.nombre, datos.rolId, datos.activo ? 1 : 0, id);
    if (!datos.activo) db.prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(id);
  })();
  return obtenerUsuario(id);
}
