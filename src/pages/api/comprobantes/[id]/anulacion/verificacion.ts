import type { APIRoute } from 'astro';
import { json } from '../../../../../lib/server/http.ts';
import { verificarAnulacion } from '../../../../../lib/server/repositorios/anulaciones.ts';
import { NO_ENCONTRADO, idValido, respuestaError } from './_comun.ts';

// HU0015: verificar en APISUNAT una anulación pendiente o sin respuesta
// (POST /api/v3/status del comprobante). No cambia el estado de la anulación.
// POST /api/comprobantes/:id/anulacion/verificacion
export const POST: APIRoute = async ({ params, locals }) => {
  const id = idValido(params.id);
  if (id === null) return json(404, NO_ENCONTRADO);
  try {
    const r = await verificarAnulacion(id, locals.usuario!.id);
    const mensaje = r.respondio
      ? `APISUNAT respondió la consulta de ${r.numero}${r.estadoProveedor ? ` (estado del comprobante: ${r.estadoProveedor})` : ''}` +
        `${r.mensaje ? `: «${r.mensaje}»` : ''}. La respuesta quedó guardada; APISUNAT no documenta cómo informa la anulación en esta consulta, ` +
        'así que el estado de la anulación no cambia.'
      : `No se pudo verificar ${r.numero} en APISUNAT${r.mensaje ? `: ${r.mensaje}` : ''}. Inténtalo de nuevo más tarde.`;
    return json(200, { respondio: r.respondio, mensaje });
  } catch (error) {
    return respuestaError(error);
  }
};
