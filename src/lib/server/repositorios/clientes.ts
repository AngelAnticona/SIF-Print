import { ErrorDuplicado, esConflictoUnico, obtenerDb } from '../db/conexion.ts';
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
