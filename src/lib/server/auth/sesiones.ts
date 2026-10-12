import { createHash, randomBytes } from 'node:crypto';
import { obtenerDb } from '../db/conexion.ts';
import type { UsuarioSesion } from '../../tipos.ts';

export const COOKIE_SESION = 'sif_sesion';

const MINUTOS_POR_DEFECTO = 15;

/**
 * Tiempo máximo de inactividad antes de que la sesión expire (HU0018).
 * Por defecto 15 minutos; configurable con SESION_INACTIVIDAD_MINUTOS.
 */
export function minutosInactividad(): number {
  const valor = Number(process.env.SESION_INACTIVIDAD_MINUTOS);
  return Number.isFinite(valor) && valor > 0 ? valor : MINUTOS_POR_DEFECTO;
}

function limiteMs(): number {
  return minutosInactividad() * 60_000;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Crea una sesión para el usuario y devuelve el token que va en la cookie. */
export function crearSesion(usuarioId: number): string {
  const db = obtenerDb();
  const ahora = Date.now();
  // Limpieza de sesiones vencidas de cualquier usuario.
  db.prepare('DELETE FROM sesiones WHERE ultima_actividad < ?').run(ahora - limiteMs());

  const token = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sesiones (token_hash, usuario_id, creada_en, ultima_actividad) VALUES (?, ?, ?, ?)').run(
    hashToken(token),
    usuarioId,
    ahora,
    ahora,
  );
  return token;
}

interface FilaSesion {
  ultima_actividad: number;
  id: number;
  nombre: string;
  correo: string;
  activo: number;
  rol_id: number;
  rol_clave: string;
  rol_nombre: string;
  ruta_inicio: string;
}

/**
 * Valida el token de la cookie. Devuelve el usuario con sus permisos actuales y
 * renueva el tiempo de inactividad; devuelve null (y elimina la sesión) si no
 * existe, superó el tiempo de inactividad o la cuenta fue desactivada.
 */
export function resolverSesion(token: string): UsuarioSesion | null {
  const db = obtenerDb();
  const tokenHash = hashToken(token);
  const fila = db
    .prepare(
      `SELECT s.ultima_actividad, u.id, u.nombre, u.correo, u.activo,
              r.id AS rol_id, r.clave AS rol_clave, r.nombre AS rol_nombre, r.ruta_inicio
         FROM sesiones s
         JOIN usuarios u ON u.id = s.usuario_id
         JOIN roles r ON r.id = u.rol_id
        WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as FilaSesion | undefined;
  if (!fila) return null;

  const ahora = Date.now();
  if (ahora - fila.ultima_actividad > limiteMs() || !fila.activo) {
    db.prepare('DELETE FROM sesiones WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  db.prepare('UPDATE sesiones SET ultima_actividad = ? WHERE token_hash = ?').run(ahora, tokenHash);

  const permisos = db
    .prepare(
      `SELECT p.clave FROM rol_permisos rp
         JOIN permisos p ON p.id = rp.permiso_id
        WHERE rp.rol_id = ?`,
    )
    .all(fila.rol_id) as { clave: string }[];

  return {
    id: fila.id,
    nombre: fila.nombre,
    correo: fila.correo,
    rolClave: fila.rol_clave,
    rolNombre: fila.rol_nombre,
    rutaInicio: fila.ruta_inicio,
    permisos: permisos.map((p) => p.clave),
  };
}

export function cerrarSesion(token: string): void {
  obtenerDb().prepare('DELETE FROM sesiones WHERE token_hash = ?').run(hashToken(token));
}

export function cerrarSesionesDeUsuario(usuarioId: number): void {
  obtenerDb().prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(usuarioId);
}
