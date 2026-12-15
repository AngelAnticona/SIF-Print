import type { APIRoute } from 'astro';
import { ErrorNoEncontrado } from '../../../lib/server/db/conexion.ts';
import { errorValidacion, json, leerJson } from '../../../lib/server/http.ts';
import { registrarIngreso } from '../../../lib/server/repositorios/inventario.ts';
import { validarIngreso } from '../../../lib/server/validacion.ts';

// Ingreso de stock: POST /api/inventario/ingresos { productoId, cantidad, motivo }
export const POST: APIRoute = async ({ request, locals }) => {
  const validacion = validarIngreso(await leerJson(request));
  if (!validacion.ok) return errorValidacion(validacion.errores);

  try {
    const producto = registrarIngreso(validacion.datos, locals.usuario!.id);
    return json(201, {
      producto,
      mensaje: `Ingreso registrado: +${validacion.datos.cantidad} u. de ${producto.nombre}. Stock actual: ${producto.stock}.`,
    });
  } catch (error) {
    if (error instanceof ErrorNoEncontrado) {
      const mensaje = 'No se encontró el producto. Es posible que ya no exista.';
      return json(404, { codigo: 'PRODUCTO_NO_ENCONTRADO', mensaje, campos: { productoId: mensaje } });
    }
    throw error;
  }
};
