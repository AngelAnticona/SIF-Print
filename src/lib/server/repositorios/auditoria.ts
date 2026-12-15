// HU0020: registro de operaciones de los usuarios (auditoría).
//
// - Cada operación relevante (venta, emisión y consulta de comprobantes,
//   cambios de stock, anulaciones) llama a `registrarAuditoria` DENTRO de la
//   misma transacción que guarda la operación: o se guardan las dos o ninguna.
// - La tabla es de solo inserción: disparadores de SQLite impiden modificar o
//   borrar filas, así que un cambio posterior de la venta o del comprobante no
//   altera lo registrado.
// - `detalle` solo lleva datos de negocio. Nunca contraseñas, tokens, cookies
//   ni datos de sesión: `limpiarDetalle` descarta además cualquier clave con un
//   nombre sospechoso por si se pasara un objeto por error.

import type Database from 'better-sqlite3';
import { obtenerDb } from '../db/conexion.ts';
import type { EventoAuditoria } from '../../tipos.ts';

export interface DatosAuditoria {
  usuarioId: number;
  accion: string;
  entidad: 'venta' | 'comprobante' | 'producto';
  entidadId: number | null;
  descripcion: string;
  detalle?: Record<string, unknown>;
}

const CLAVE_SENSIBLE = /pass|contras|token|secret|clave_api|authorization|cookie|sesion|session/i;

function limpiarDetalle(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(limpiarDetalle);
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(
      Object.entries(valor as Record<string, unknown>)
        .filter(([clave]) => !CLAVE_SENSIBLE.test(clave))
        .map(([clave, v]) => [clave, limpiarDetalle(v)]),
    );
  }
  return valor;
}

/** Guarda un evento. Debe llamarse dentro de la transacción de la operación. */
export function registrarAuditoria(db: Database.Database, datos: DatosAuditoria): void {
  const usuario = db.prepare('SELECT nombre FROM usuarios WHERE id = ?').get(datos.usuarioId) as
    | { nombre: string }
    | undefined;
  db.prepare(
    `INSERT INTO auditoria (usuario_id, usuario_nombre, accion, entidad, entidad_id, descripcion, detalle_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    datos.usuarioId,
    usuario?.nombre ?? `Usuario ${datos.usuarioId}`,
    datos.accion,
    datos.entidad,
    datos.entidadId,
    datos.descripcion.slice(0, 1000),
    datos.detalle ? JSON.stringify(limpiarDetalle(datos.detalle)).slice(0, 8000) : null,
  );
}

/** Nombre para mostrar de cada acción. */
export const NOMBRE_ACCION: Record<string, string> = {
  'venta.registrar': 'Venta registrada',
  'venta.detalles': 'Edición de detalles adicionales',
  'comprobante.emitir': 'Emisión de comprobante',
  'comprobante.consultar': 'Consulta de estado de comprobante',
  'comprobante.simulador': 'Comprobante del simulador anterior',
  'comprobante.anular': 'Anulación de comprobante',
  'comprobante.anular_verificar': 'Verificación de anulación',
  'comprobante.anular_reintentar': 'Reintento de anulación',
  'stock.ingreso': 'Ingreso de stock',
  'stock.reversion': 'Reversión de ingreso de stock',
  'stock.correccion': 'Corrección de ingreso de stock',
};

export interface FiltrosAuditoria {
  usuarioId?: number;
  desde?: string;
  hasta?: string;
  accion?: string;
}

const POR_PAGINA = 100;

/**
 * Eventos más recientes primero, filtrados por usuario, fecha o rango (fecha
 * local del servidor, igual que el resto de la aplicación) y acción.
 */
export function listarAuditoria(
  filtros: FiltrosAuditoria,
  pagina = 1,
): { eventos: EventoAuditoria[]; total: number; porPagina: number } {
  const condiciones: string[] = [];
  const parametros: Record<string, unknown> = {};
  if (filtros.usuarioId !== undefined) {
    condiciones.push('a.usuario_id = @usuarioId');
    parametros.usuarioId = filtros.usuarioId;
  }
  if (filtros.desde) {
    condiciones.push(`date(a.creado_en, 'localtime') >= @desde`);
    parametros.desde = filtros.desde;
  }
  if (filtros.hasta) {
    condiciones.push(`date(a.creado_en, 'localtime') <= @hasta`);
    parametros.hasta = filtros.hasta;
  }
  if (filtros.accion) {
    condiciones.push('a.accion = @accion');
    parametros.accion = filtros.accion;
  }
  const where = condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : '';
  const db = obtenerDb();
  const { total } = db.prepare(`SELECT count(*) AS total FROM auditoria a ${where}`).get(parametros) as { total: number };
  const filas = db
    .prepare(
      `SELECT a.id, a.usuario_id, a.usuario_nombre, a.accion, a.entidad, a.entidad_id, a.descripcion, a.origen,
              datetime(a.creado_en, 'localtime') AS creado_en
         FROM auditoria a ${where}
        ORDER BY a.creado_en DESC, a.id DESC
        LIMIT @limite OFFSET @desplazamiento`,
    )
    .all({ ...parametros, limite: POR_PAGINA, desplazamiento: (Math.max(1, pagina) - 1) * POR_PAGINA }) as {
    id: number;
    usuario_id: number | null;
    usuario_nombre: string;
    accion: string;
    entidad: string;
    entidad_id: number | null;
    descripcion: string;
    origen: 'sistema' | 'historial';
    creado_en: string;
  }[];
  return {
    total,
    porPagina: POR_PAGINA,
    eventos: filas.map((f) => ({
      id: f.id,
      usuarioId: f.usuario_id,
      usuarioNombre: f.usuario_nombre,
      accion: f.accion,
      entidad: f.entidad,
      entidadId: f.entidad_id,
      descripcion: f.descripcion,
      origen: f.origen,
      creadoEn: f.creado_en,
    })),
  };
}

/** Usuarios que aparecen en la auditoría (para el filtro), incluidos los inactivos. */
export function usuariosAuditados(): { id: number; nombre: string }[] {
  return obtenerDb()
    .prepare(
      `SELECT u.id, u.nombre FROM usuarios u
        WHERE u.id IN (SELECT DISTINCT usuario_id FROM auditoria WHERE usuario_id IS NOT NULL)
        ORDER BY u.nombre`,
    )
    .all() as { id: number; nombre: string }[];
}

/** Acciones registradas (para el filtro). */
export function accionesAuditadas(): string[] {
  return (obtenerDb().prepare('SELECT DISTINCT accion FROM auditoria ORDER BY accion').all() as { accion: string }[]).map(
    (f) => f.accion,
  );
}
