import type { APIRoute } from 'astro';
import { errorValidacion, json, leerJson } from '../../../../../lib/server/http.ts';
import { solicitarAnulacion } from '../../../../../lib/server/repositorios/anulaciones.ts';
import { validarMotivoAnulacion } from '../../../../../lib/server/validacion.ts';
import { NO_ENCONTRADO, idValido, respuestaError } from './_comun.ts';

const MENSAJE = {
  aceptada: (n: string) => `APISUNAT aceptó la anulación de ${n} en su ambiente de pruebas. Sin validez tributaria.`,
  pendiente: (n: string) => `APISUNAT recibió la anulación de ${n} y su estado es PENDIENTE. El comprobante aún no figura como anulado.`,
  rechazada: (n: string) => `APISUNAT no aceptó la anulación de ${n}. El comprobante NO quedó anulado.`,
  sin_respuesta: (n: string) =>
    `No se obtuvo respuesta de APISUNAT para la anulación de ${n}. NO se marcó como anulado: verifica su estado antes de reintentar.`,
  enviando: (n: string) => `La anulación de ${n} sigue en curso.`,
};

// HU0015: solicitar la anulación de un comprobante en APISUNAT (pruebas).
// POST /api/comprobantes/:id/anulacion { motivo, confirmado: true }
// El permiso `comprobantes.anular` lo comprueba src/middleware.ts.
export const POST: APIRoute = async ({ params, request, locals }) => {
  const id = idValido(params.id);
  if (id === null) return json(404, NO_ENCONTRADO);

  const cuerpo = await leerJson(request);
  // La confirmación explícita también se exige en el servidor.
  if (cuerpo.confirmado !== true) {
    return json(400, { codigo: 'SIN_CONFIRMAR', mensaje: 'Confirma la anulación antes de enviarla.' });
  }
  const validacion = validarMotivoAnulacion(cuerpo);
  if (!validacion.ok) return errorValidacion(validacion.errores);

  try {
    const { estado, numero, mensaje } = await solicitarAnulacion(id, validacion.motivo, locals.usuario!.id);
    const texto = `${MENSAJE[estado](numero)}${mensaje ? ` Respuesta: ${mensaje}` : ''}`;
    return json(200, { estado, mensaje: texto });
  } catch (error) {
    return respuestaError(error);
  }
};
