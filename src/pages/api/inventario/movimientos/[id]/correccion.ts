import type { APIRoute } from 'astro';
import { ErrorNoEncontrado } from '../../../../../lib/server/db/conexion.ts';
import { errorValidacion, json, leerJson } from '../../../../../lib/server/http.ts';
import {
  ErrorCorreccion,
  ErrorStockInsuficiente,
  corregirIngreso,
} from '../../../../../lib/server/repositorios/inventario.ts';
import { validarCorreccion } from '../../../../../lib/server/validacion.ts';

const NO_ENCONTRADO = {
  codigo: 'MOVIMIENTO_NO_ENCONTRADO',
  mensaje: 'No se encontró el movimiento de stock. Es posible que ya no exista.',
};

const u = (n: number) => `${n.toLocaleString('es-PE')} u.`;
const conSigno = (n: number) => (n > 0 ? `+${u(n)}` : `−${u(-n)}`);

// Corregir la cantidad registrada en un ingreso de stock:
// POST /api/inventario/movimientos/:id/correccion { cantidadCorregida, cantidadRegistrada, motivo }
// El permiso `inventario.corregir` lo comprueba src/middleware.ts antes de llegar aquí.
export const POST: APIRoute = async ({ params, request, locals }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return json(404, NO_ENCONTRADO);

  const validacion = validarCorreccion(await leerJson(request));
  if (!validacion.ok) return errorValidacion(validacion.errores);
  const { cantidadCorregida, cantidadRegistrada } = validacion.datos;

  try {
    const r = corregirIngreso(id, validacion.datos, locals.usuario!.id);
    return json(201, {
      ...r,
      mensaje:
        `Ingreso N.° ${id} corregido de ${u(r.cantidadAnterior)} a ${u(r.cantidadCorregida)}: ` +
        `ajuste de ${conSigno(r.diferencia)} en ${r.producto.nombre} (${r.producto.sku}). ` +
        `Stock: ${u(r.stockAnterior)} → ${u(r.stockResultante)}`,
    });
  } catch (error) {
    if (error instanceof ErrorNoEncontrado) return json(404, NO_ENCONTRADO);
    if (error instanceof ErrorCorreccion) {
      const vigente = error.cantidadVigente ?? 0;
      const mensajes: Record<ErrorCorreccion['codigo'], string> = {
        NO_CORREGIBLE: 'Solo se puede corregir la cantidad de ingresos de stock. Las ventas no se corrigen desde Inventario.',
        YA_REVERTIDO: 'Este ingreso ya fue revertido por completo, por lo que no puede corregirse.',
        SIN_CAMBIO: `El ingreso ya registra ${u(vigente)}. No hay nada que corregir.`,
        CANTIDAD_DESACTUALIZADA:
          `El ingreso cambió mientras revisabas la corrección: ahora registra ${u(vigente)} ` +
          `(no ${u(cantidadRegistrada)}). No se modificó nada; vuelve a abrir la corrección.`,
      };
      return json(409, { codigo: error.codigo, cantidadVigente: error.cantidadVigente, mensaje: mensajes[error.codigo] });
    }
    if (error instanceof ErrorStockInsuficiente) {
      const diferencia = cantidadCorregida - cantidadRegistrada;
      return json(409, {
        codigo: 'STOCK_INSUFICIENTE',
        stockActual: error.disponible,
        mensaje:
          `La corrección no puede aplicarse: el stock actual es ${u(error.disponible)} y un ajuste de ` +
          `${conSigno(diferencia)} lo dejaría en ${error.disponible + diferencia} u. ` +
          `Revisa el inventario y los movimientos relacionados (ventas, otras correcciones o reversiones) ` +
          `antes de corregir. No se modificó el stock.`,
      });
    }
    throw error;
  }
};
