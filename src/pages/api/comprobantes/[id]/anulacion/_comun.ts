// Respuestas compartidas por los endpoints de anulación (HU0015).
import { ErrorNoEncontrado } from '../../../../../lib/server/db/conexion.ts';
import { json } from '../../../../../lib/server/http.ts';
import { ErrorAnulacion } from '../../../../../lib/server/repositorios/anulaciones.ts';

export const NO_ENCONTRADO = {
  codigo: 'COMPROBANTE_NO_ENCONTRADO',
  mensaje: 'No se encontró el comprobante. Es posible que ya no exista.',
};

export function idValido(valor: string | undefined): number | null {
  const id = Number(valor);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Convierte los errores conocidos en respuestas; relanza el resto. */
export function respuestaError(error: unknown): Response {
  if (error instanceof ErrorNoEncontrado) return json(404, NO_ENCONTRADO);
  if (error instanceof ErrorAnulacion) {
    const estado = error.codigo === 'NO_CONFIGURADA' ? 503 : error.codigo === 'NO_ELEGIBLE' ? 422 : 409;
    return json(estado, { codigo: error.codigo, mensaje: error.message });
  }
  throw error;
}
