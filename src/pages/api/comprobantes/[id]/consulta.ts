import type { APIRoute } from 'astro';
import { ErrorNoEncontrado } from '../../../../lib/server/db/conexion.ts';
import { json } from '../../../../lib/server/http.ts';
import { ErrorComprobante, consultarComprobante } from '../../../../lib/server/repositorios/comprobantes.ts';
import { etiquetaEstado } from '../../../../lib/comprobantes.ts';

const NO_ENCONTRADO = {
  codigo: 'COMPROBANTE_NO_ENCONTRADO',
  mensaje: 'No se encontró el comprobante. Es posible que ya no exista.',
};

// HU008: consultar en APISUNAT el estado de un comprobante pendiente o sin
// respuesta. Si APISUNAT no lo tiene registrado tras una respuesta perdida, se
// reenvía la MISMA solicitud (mismo número): nunca se crea un duplicado.
// POST /api/comprobantes/:id/consulta
// El permiso `comprobantes.emitir` lo comprueba src/middleware.ts.
export const POST: APIRoute = async ({ params, locals }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return json(404, NO_ENCONTRADO);

  try {
    const { comprobante: c, accion } = await consultarComprobante(id, locals.usuario!.id);
    const estado = etiquetaEstado(c.estado);
    const mensaje =
      accion === 'sin_cambios'
        ? `No se pudo confirmar el estado de ${c.numero}; sigue «${estado}». ${c.envios[0]?.mensaje ?? ''}`.trim()
        : accion === 'reenviado'
          ? `APISUNAT no tenía registrado ${c.numero}: se reenvió la misma solicitud. Estado: «${estado}».`
          : `Estado de ${c.numero} según APISUNAT: «${estado}».`;
    return json(200, { estado: c.estado, accion, mensaje });
  } catch (error) {
    if (error instanceof ErrorNoEncontrado) return json(404, NO_ENCONTRADO);
    if (error instanceof ErrorComprobante) {
      return json(error.codigo === 'NO_CONFIGURADA' ? 503 : 409, { codigo: error.codigo, mensaje: error.message });
    }
    throw error;
  }
};
