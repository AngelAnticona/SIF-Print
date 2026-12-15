import type { APIRoute } from 'astro';
import { errorValidacion, json, leerJson } from '../../../lib/server/http.ts';
import { actualizarProducto } from '../../../lib/server/repositorios/productos.ts';
import { validarProductoEditado } from '../../../lib/server/validacion.ts';

const NO_ENCONTRADO = { codigo: 'PRODUCTO_NO_ENCONTRADO', mensaje: 'No se encontró el producto. Es posible que ya no exista.' };

// HU0014: PUT /api/productos/:id — actualiza nombre, descripción, precio y disponibilidad.
export const PUT: APIRoute = async ({ params, request }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return json(404, NO_ENCONTRADO);

  const validacion = validarProductoEditado(await leerJson(request));
  if (!validacion.ok) return errorValidacion(validacion.errores);

  const producto = actualizarProducto(id, validacion.datos);
  if (!producto) return json(404, NO_ENCONTRADO);
  return json(200, { producto, mensaje: `Cambios guardados en ${producto.nombre} (${producto.sku}).` });
};
