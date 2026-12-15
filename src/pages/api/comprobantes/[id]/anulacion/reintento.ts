import type { APIRoute } from 'astro';
import { json, leerJson } from '../../../../../lib/server/http.ts';
import { reintentarAnulacion } from '../../../../../lib/server/repositorios/anulaciones.ts';
import { NO_ENCONTRADO, idValido, respuestaError } from './_comun.ts';

// HU0015: reintentar una anulación sin respuesta, solo tras verificarla.
// Reenvía exactamente la misma solicitud. POST /api/comprobantes/:id/anulacion/reintento { confirmado: true }
export const POST: APIRoute = async ({ params, request, locals }) => {
  const id = idValido(params.id);
  if (id === null) return json(404, NO_ENCONTRADO);
  if ((await leerJson(request)).confirmado !== true) {
    return json(400, { codigo: 'SIN_CONFIRMAR', mensaje: 'Confirma el reintento antes de enviarlo.' });
  }
  try {
    const { estado, numero, mensaje } = await reintentarAnulacion(id, locals.usuario!.id);
    const resumen =
      estado === 'aceptada'
        ? `APISUNAT aceptó la anulación de ${numero} en su ambiente de pruebas.`
        : estado === 'pendiente'
          ? `APISUNAT recibió la anulación de ${numero}; estado PENDIENTE.`
          : estado === 'rechazada'
            ? `APISUNAT no aceptó la anulación de ${numero}. No quedó anulado.`
            : `La anulación de ${numero} sigue sin confirmar. No se marcó como anulado.`;
    return json(200, { estado, mensaje: `${resumen}${mensaje ? ` ${mensaje}` : ''}` });
  } catch (error) {
    return respuestaError(error);
  }
};
