import type { APIRoute } from 'astro';
import { ErrorNoEncontrado } from '../../../../../lib/server/db/conexion.ts';
import { errorValidacion, json, leerJson } from '../../../../../lib/server/http.ts';
import {
  ErrorReversion,
  ErrorStockInsuficiente,
  revertirIngreso,
} from '../../../../../lib/server/repositorios/inventario.ts';
import { validarReversion } from '../../../../../lib/server/validacion.ts';

const NO_ENCONTRADO = {
  codigo: 'MOVIMIENTO_NO_ENCONTRADO',
  mensaje: 'No se encontró el movimiento de stock. Es posible que ya no exista.',
};

// Revertir un ingreso manual de stock: POST /api/inventario/movimientos/:id/reversion { motivo }
// El permiso `inventario.revertir` lo comprueba src/middleware.ts antes de llegar aquí.
export const POST: APIRoute = async ({ params, request, locals }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return json(404, NO_ENCONTRADO);

  const validacion = validarReversion(await leerJson(request));
  if (!validacion.ok) return errorValidacion(validacion.errores);

  try {
    const { producto, reversionId, cantidad } = revertirIngreso(id, validacion.datos, locals.usuario!.id);
    return json(201, {
      producto,
      reversionId,
      mensaje:
        `Ingreso N.° ${id} revertido: −${cantidad} u. de ${producto.nombre} (${producto.sku}). ` +
        `Stock actual: ${producto.stock}.`,
    });
  } catch (error) {
    if (error instanceof ErrorNoEncontrado) return json(404, NO_ENCONTRADO);
    if (error instanceof ErrorReversion) {
      return json(409, {
        codigo: error.codigo,
        mensaje:
          error.codigo === 'YA_REVERTIDO'
            ? `Este ingreso ya fue revertido (movimiento N.° ${error.revertidoPorId}). No se puede revertir dos veces.`
            : 'Solo se pueden revertir ingresos manuales de stock. Los movimientos de ventas no se revierten desde Inventario.',
      });
    }
    if (error instanceof ErrorStockInsuficiente) {
      return json(409, {
        codigo: 'STOCK_INSUFICIENTE',
        mensaje:
          `El ingreso no puede revertirse porque parte del stock ya no está disponible: ` +
          `quedan ${error.disponible} u. y la reversión necesita descontar más. No se modificó el stock.`,
      });
    }
    throw error;
  }
};
