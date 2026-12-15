import type { APIRoute } from 'astro';
import { ErrorDuplicado } from '../../../lib/server/db/conexion.ts';
import { errorValidacion, json, leerJson } from '../../../lib/server/http.ts';
import { buscarProductoPorSku, registrarProducto, sugerirProductos } from '../../../lib/server/repositorios/productos.ts';
import { normalizarSku, validarProducto } from '../../../lib/server/validacion.ts';

// GET /api/productos?q=texto — sugerencias por SKU o nombre mientras se escribe.
// HU002: GET /api/productos?sku=XXX — búsqueda exacta por SKU.
export const GET: APIRoute = ({ url }) => {
  if (url.searchParams.has('q')) {
    const texto = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
    return json(200, { productos: texto ? sugerirProductos(texto) : [] });
  }

  const sku = normalizarSku(url.searchParams.get('sku'));
  if (!sku) return errorValidacion({ sku: 'Ingresa el SKU que deseas buscar.' });

  const producto = buscarProductoPorSku(sku);
  if (!producto) {
    return json(404, { codigo: 'PRODUCTO_NO_ENCONTRADO', mensaje: `No se encontró ningún producto con el SKU ${sku}.` });
  }
  return json(200, { producto });
};

// HU001: POST /api/productos
export const POST: APIRoute = async ({ request }) => {
  const validacion = validarProducto(await leerJson(request));
  if (!validacion.ok) return errorValidacion(validacion.errores);

  try {
    const producto = registrarProducto(validacion.datos);
    return json(201, { producto, mensaje: `Producto registrado con el SKU ${producto.sku}.` });
  } catch (error) {
    if (error instanceof ErrorDuplicado) {
      const mensaje = `El SKU ${validacion.datos.sku} ya está registrado.`;
      return json(409, { codigo: 'SKU_DUPLICADO', mensaje, campos: { sku: mensaje } });
    }
    throw error;
  }
};
