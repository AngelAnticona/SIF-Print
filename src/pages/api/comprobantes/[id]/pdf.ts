import type { APIRoute } from 'astro';
import { json } from '../../../../lib/server/http.ts';
import { obtenerComprobante } from '../../../../lib/server/repositorios/comprobantes.ts';

// HU0011: descargar o imprimir el PDF REAL del comprobante, tal como lo
// devolvió APISUNAT (enlace guardado en `pdf_json` al emitir o consultar).
// GET /api/comprobantes/:id/pdf?formato=a4|ticket&modo=descarga|ver
//
// - Nunca se genera un PDF: si APISUNAT no devolvió el enlace o el archivo no
//   es un PDF, se responde con un error explicativo.
// - Solo se descargan enlaces https del dominio del ambiente de pruebas de
//   APISUNAT (evita que el servidor descargue direcciones arbitrarias).
// - No se envía el token a ese enlace: APISUNAT lo publica sin autenticación.
// - Solo lectura: no cambia el comprobante, la venta ni el stock.
// El permiso `comprobantes.emitir` lo comprueba src/middleware.ts.

const HOST_PERMITIDO = 'sandbox.apisunat.pe';
const MAXIMO_BYTES = 15 * 1024 * 1024;
const TIEMPO_ESPERA_MS = 20_000;

export const GET: APIRoute = async ({ params, url }) => {
  const id = Number(params.id);
  const comprobante = Number.isInteger(id) && id > 0 ? obtenerComprobante(id) : null;
  if (!comprobante) return json(404, { codigo: 'COMPROBANTE_NO_ENCONTRADO', mensaje: 'No se encontró el comprobante.' });

  if (comprobante.proveedor !== 'apisunat') {
    return json(404, {
      codigo: 'PDF_NO_DISPONIBLE',
      mensaje: `${comprobante.numero} es un registro del simulador anterior: no tiene PDF de APISUNAT y no se puede descargar ni imprimir.`,
    });
  }
  const formatos = Object.keys(comprobante.pdf);
  const formato = url.searchParams.get('formato') ?? formatos[0] ?? '';
  const enlace = comprobante.pdf[formato];
  if (!enlace) {
    return json(404, {
      codigo: 'PDF_NO_DISPONIBLE',
      mensaje:
        formatos.length === 0
          ? `APISUNAT todavía no ha devuelto el PDF de ${comprobante.numero}. No se puede descargar ni imprimir aún.`
          : `El formato «${formato}» no está disponible para ${comprobante.numero}.`,
    });
  }

  let destino: URL;
  try {
    destino = new URL(enlace);
  } catch {
    return json(502, { codigo: 'PDF_NO_DISPONIBLE', mensaje: 'El enlace del PDF guardado no es válido.' });
  }
  if (destino.protocol !== 'https:' || destino.hostname !== HOST_PERMITIDO) {
    return json(502, { codigo: 'PDF_NO_DISPONIBLE', mensaje: 'El enlace del PDF no pertenece al ambiente de pruebas de APISUNAT.' });
  }

  let respuesta: Response;
  let contenido: Uint8Array<ArrayBuffer>;
  try {
    respuesta = await fetch(destino, { redirect: 'error', signal: AbortSignal.timeout(TIEMPO_ESPERA_MS) });
    if (!respuesta.ok) {
      return json(502, {
        codigo: 'PDF_NO_DISPONIBLE',
        mensaje: `APISUNAT no entregó el PDF de ${comprobante.numero} (HTTP ${respuesta.status}). Inténtalo más tarde.`,
      });
    }
    const largo = Number(respuesta.headers.get('content-length') ?? 0);
    if (largo > MAXIMO_BYTES) {
      return json(502, { codigo: 'PDF_NO_DISPONIBLE', mensaje: 'El archivo devuelto por APISUNAT es demasiado grande.' });
    }
    contenido = new Uint8Array(await respuesta.arrayBuffer());
  } catch {
    return json(504, {
      codigo: 'PDF_NO_DISPONIBLE',
      mensaje: `No se pudo obtener el PDF de ${comprobante.numero} desde APISUNAT (sin conexión o tiempo agotado). Inténtalo más tarde.`,
    });
  }

  // Debe ser realmente un PDF (firma «%PDF»); si no, no se entrega.
  const esPdf = contenido.length > 4 && new TextDecoder().decode(contenido.slice(0, 5)).startsWith('%PDF');
  if (!esPdf || contenido.length > MAXIMO_BYTES) {
    return json(502, {
      codigo: 'PDF_NO_DISPONIBLE',
      mensaje: `APISUNAT no devolvió un PDF válido para ${comprobante.numero}. No se puede descargar ni imprimir aún.`,
    });
  }

  const nombre = `${comprobante.numero}-${formato.replace(/[^a-z0-9]/gi, '')}.pdf`;
  const disposicion = url.searchParams.get('modo') === 'ver' ? 'inline' : 'attachment';
  return new Response(contenido, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${disposicion}; filename="${nombre}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};
