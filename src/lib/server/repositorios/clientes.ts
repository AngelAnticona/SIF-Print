import { ErrorDuplicado, esConflictoUnico, obtenerDb, patronContiene } from '../db/conexion.ts';
import type { Cliente, TipoDocumento } from '../../tipos.ts';
import type { DatosCliente } from '../validacion.ts';

interface FilaCliente {
  id: number;
  tipo_documento: TipoDocumento;
  numero_documento: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
  creado_en: string;
}

const COLUMNAS = 'id, tipo_documento, numero_documento, nombre, telefono, correo, direccion, creado_en';

function aCliente(fila: FilaCliente): Cliente {
  return {
    id: fila.id,
    tipoDocumento: fila.tipo_documento,
    numeroDocumento: fila.numero_documento,
    nombre: fila.nombre,
    telefono: fila.telefono,
    correo: fila.correo,
    direccion: fila.direccion,
    creadoEn: fila.creado_en,
  };
}

export function buscarClientePorDocumento(numeroDocumento: string): Cliente | null {
  const fila = obtenerDb()
    .prepare(`SELECT ${COLUMNAS} FROM clientes WHERE numero_documento = ?`)
    .get(numeroDocumento) as FilaCliente | undefined;
  return fila ? aCliente(fila) : null;
}

export function obtenerCliente(id: number): Cliente | null {
  const fila = obtenerDb().prepare(`SELECT ${COLUMNAS} FROM clientes WHERE id = ?`).get(id) as
    | FilaCliente
    | undefined;
  return fila ? aCliente(fila) : null;
}

/** Campos de identidad del cliente que no se pueden cambiar si ya tiene ventas. */
export const CAMPOS_IDENTIDAD = ['tipoDocumento', 'numeroDocumento', 'nombre'] as const;

/**
 * Se lanza al intentar cambiar el documento o el nombre de un cliente que ya
 * tiene ventas registradas. No se modifica nada.
 */
export class ErrorIdentidadBloqueada extends Error {
  ventas: number;
  campos: (typeof CAMPOS_IDENTIDAD)[number][];

  constructor(ventas: number, campos: (typeof CAMPOS_IDENTIDAD)[number][]) {
    super('El cliente tiene ventas: su identidad no se puede modificar');
    this.name = 'ErrorIdentidadBloqueada';
    this.ventas = ventas;
    this.campos = campos;
  }
}

/** Número de ventas registradas a nombre del cliente. */
export function contarVentasCliente(id: number): number {
  return (obtenerDb().prepare('SELECT count(*) AS n FROM ventas WHERE cliente_id = ?').get(id) as { n: number }).n;
}

/**
 * Actualiza los datos del cliente. Devuelve null si ya no existe y lanza
 * ErrorDuplicado si el DNI o RUC pertenece a otro cliente (lo garantiza la
 * restricción UNIQUE; en ese caso no se modifica nada).
 *
 * Si el cliente ya tiene al menos una venta, su identidad (tipo y número de
 * documento, nombres y apellidos o razón social) no se puede cambiar: se lanza
 * ErrorIdentidadBloqueada. Teléfono, correo y dirección siguen siendo
 * editables. La comprobación y el cambio van en una transacción `immediate`,
 * así que una venta registrada al mismo tiempo no puede colarse entre ambos.
 * Además, cada venta guarda su propia copia de la identidad del cliente.
 */
export function actualizarCliente(id: number, datos: DatosCliente): Cliente | null {
  const db = obtenerDb();
  try {
    return db
      .transaction((): Cliente | null => {
        const actual = obtenerCliente(id);
        if (!actual) return null;
        const ventas = contarVentasCliente(id);
        if (ventas > 0) {
          const cambiados = CAMPOS_IDENTIDAD.filter((campo) => actual[campo] !== datos[campo]);
          if (cambiados.length > 0) throw new ErrorIdentidadBloqueada(ventas, cambiados);
        }
        db.prepare(
          `UPDATE clientes
              SET tipo_documento = ?, numero_documento = ?, nombre = ?, telefono = ?, correo = ?, direccion = ?,
                  actualizado_en = datetime('now')
            WHERE id = ?`,
        ).run(datos.tipoDocumento, datos.numeroDocumento, datos.nombre, datos.telefono, datos.correo, datos.direccion, id);
        return obtenerCliente(id);
      })
      .immediate();
  } catch (error) {
    if (esConflictoUnico(error)) throw new ErrorDuplicado('numeroDocumento');
    throw error;
  }
}

/** Lista los clientes por nombre. Con `busqueda`, solo los que la contienen en el nombre o en el DNI/RUC. */
export function listarClientes(busqueda = ''): Cliente[] {
  const db = obtenerDb();
  const orden = 'ORDER BY nombre COLLATE NOCASE, id';
  const filas = busqueda
    ? db
        .prepare(
          `SELECT ${COLUMNAS} FROM clientes
            WHERE nombre LIKE @patron ESCAPE '\\' OR numero_documento LIKE @patron ESCAPE '\\'
            ${orden}`,
        )
        .all({ patron: patronContiene(busqueda) })
    : db.prepare(`SELECT ${COLUMNAS} FROM clientes ${orden}`).all();
  return (filas as FilaCliente[]).map(aCliente);
}

/** Guarda el cliente. Lanza ErrorDuplicado si el DNI o RUC ya está registrado. */
export function registrarCliente(datos: DatosCliente): Cliente {
  const db = obtenerDb();
  try {
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO clientes (tipo_documento, numero_documento, nombre, telefono, correo, direccion)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(datos.tipoDocumento, datos.numeroDocumento, datos.nombre, datos.telefono, datos.correo, datos.direccion);
    return aCliente(db.prepare(`SELECT ${COLUMNAS} FROM clientes WHERE id = ?`).get(lastInsertRowid) as FilaCliente);
  } catch (error) {
    if (esConflictoUnico(error)) throw new ErrorDuplicado('numeroDocumento');
    throw error;
  }
}
