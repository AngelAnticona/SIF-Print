import type { APIRoute } from 'astro';
import { ErrorNoEncontrado } from '../../../../lib/server/db/conexion.ts';
import { errorValidacion, json, leerJson } from '../../../../lib/server/http.ts';
import { ErrorComprobante, emitirComprobante } from '../../../../lib/server/repositorios/comprobantes.ts';
import type { Comprobante, TipoComprobante } from '../../../../lib/tipos.ts';

const NO_ENCONTRADA = { codigo: 'VENTA_NO_ENCONTRADA', mensaje: 'No se encontró la venta. Es posible que ya no exista.' };
const TIPOS: TipoComprobante[] = ['boleta', 'factura'];

/** Mensaje para el vendedor según el estado que quedó guardado. */
function mensajeEmision(c: Comprobante): string {
  const nombre = `${c.tipo === 'boleta' ? 'Boleta' : 'Factura'} ${c.numero}`;
  switch (c.estado) {
    case 'aceptado':
      return `${nombre} emitida: APISUNAT la aceptó en su ambiente de pruebas.`;
    case 'pendiente':
      return `${nombre} enviada: APISUNAT la recibió y su validación está pendiente.`;
    case 'rechazado':
      return `${nombre} rechazada por APISUNAT. Motivo: ${c.motivoEstado}`;
    case 'error':
      return `APISUNAT no procesó la ${c.tipo}. Motivo: ${c.motivoEstado}`;
    default:
      return `No se obtuvo respuesta de APISUNAT para ${nombre}. ${c.motivoEstado ?? ''} Consulta el estado antes de volver a emitir.`;
  }
}

// HU006 / HU007: emitir la boleta o factura de una venta en APISUNAT (pruebas).
// POST /api/ventas/:id/comprobantes { tipo: 'boleta' | 'factura' }
// El permiso `comprobantes.emitir` lo comprueba src/middleware.ts.
export const POST: APIRoute = async ({ params, request, locals }) => {
  const ventaId = Number(params.id);
  if (!Number.isInteger(ventaId) || ventaId <= 0) return json(404, NO_ENCONTRADA);

  const { tipo } = await leerJson(request);
  if (typeof tipo !== 'string' || !TIPOS.includes(tipo as TipoComprobante)) {
    return errorValidacion({ tipo: 'Selecciona «Boleta» o «Factura».' });
  }

  try {
    const comprobante = await emitirComprobante(ventaId, tipo as TipoComprobante, locals.usuario!.id);
    // 201: el intento quedó guardado, cualquiera sea la respuesta de APISUNAT.
    return json(201, { comprobante: { id: comprobante.id, estado: comprobante.estado }, mensaje: mensajeEmision(comprobante) });
  } catch (error) {
    if (error instanceof ErrorNoEncontrado) return json(404, NO_ENCONTRADA);
    if (error instanceof ErrorComprobante) {
      const estado = error.codigo === 'NO_CONFIGURADA' ? 503 : error.codigo === 'YA_EXISTE' ? 409 : 422;
      return json(estado, { codigo: error.codigo, mensaje: error.message, comprobanteId: error.comprobanteId });
    }
    throw error;
  }
};
