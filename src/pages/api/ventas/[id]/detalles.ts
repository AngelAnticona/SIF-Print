import type { APIRoute } from 'astro';
import { ErrorNoEncontrado } from '../../../../lib/server/db/conexion.ts';
import { errorValidacion, json, leerJson } from '../../../../lib/server/http.ts';
import { actualizarDetallesAdicionales } from '../../../../lib/server/repositorios/ventas.ts';
import { validarDetallesAdicionales } from '../../../../lib/server/validacion.ts';

const NO_ENCONTRADA = { codigo: 'VENTA_NO_ENCONTRADA', mensaje: 'No se encontró la venta. Es posible que ya no exista.' };

// PUT /api/ventas/:id/detalles { detallesAdicionales }
export const PUT: APIRoute = async ({ params, request, locals }) => {
  const ventaId = Number(params.id);
  if (!Number.isInteger(ventaId) || ventaId <= 0) return json(404, NO_ENCONTRADA);

  const validacion = validarDetallesAdicionales(await leerJson(request));
  if (!validacion.ok) return errorValidacion(validacion.errores);

  try {
    const resultado = actualizarDetallesAdicionales(ventaId, validacion.datos, locals.usuario!.id);
    return json(200, {
      ...resultado,
      mensaje: resultado.sinCambios
        ? 'No hubo cambios en los detalles adicionales.'
        : 'Detalles adicionales actualizados y registrados en el historial.',
    });
  } catch (error) {
    if (error instanceof ErrorNoEncontrado) return json(404, NO_ENCONTRADA);
    throw error;
  }
};
