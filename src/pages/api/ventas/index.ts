import type { APIRoute } from 'astro';
import { errorValidacion, json, leerJson } from '../../../lib/server/http.ts';
import { ErrorVenta, listarMetodosPago, registrarVenta } from '../../../lib/server/repositorios/ventas.ts';
import { validarVenta } from '../../../lib/server/validacion.ts';

// HU004, HU005, HU009, HU0012: POST /api/ventas { clienteId, metodoPago, lineas: [{ productoId, cantidad }] }
export const POST: APIRoute = async ({ request, locals }) => {
  const metodos = listarMetodosPago().map((metodo) => metodo.clave);
  const validacion = validarVenta(await leerJson(request), metodos);
  if (!validacion.ok) return errorValidacion(validacion.errores);

  try {
    const venta = registrarVenta(validacion.datos, locals.usuario!.id);
    return json(201, { venta, mensaje: `Venta N.° ${venta.id} registrada.` });
  } catch (error) {
    if (error instanceof ErrorVenta) {
      return json(409, {
        codigo: 'VENTA_NO_VALIDA',
        mensaje: 'No se confirmó la venta. Revisa los datos marcados.',
        campos: error.campos,
        lineas: error.lineas,
        stock: error.stock,
      });
    }
    throw error;
  }
};
