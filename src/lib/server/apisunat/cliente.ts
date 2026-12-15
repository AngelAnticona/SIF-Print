// Cliente HTTP de APISUNAT (apisunat.pe), SOLO para su ambiente de pruebas.
//
// Todo lo que usa este archivo está en la documentación oficial:
// - URL del sandbox, encabezados `Content-Type: application/json` y
//   `Authorization: Bearer <token>`: https://docs.apisunat.pe/configuracion-api
// - Emisión: POST /api/v3/documents
//   https://docs.apisunat.pe/facturacion/boleta-de-venta/boleta-simple-18
//   https://docs.apisunat.pe/facturacion/factura-electronica/factura-simple
// - Consulta: POST /api/v3/status { documento, serie, numero }
//   https://docs.apisunat.pe/consultar-estado
// - Respuestas: { success, message, payload? }; payload.estado documentado:
//   ACEPTADO, PENDIENTE, RECHAZADO; payload.hash, xml, cdr, pdf.
// - Anulación (HU0015), sección «Anular comprobante»:
//   https://docs.apisunat.pe/facturacion/anular-comprobante
//   Factura: POST /api/v3/voided (comunicación de baja)
//   https://docs.apisunat.pe/facturacion/anular-comprobante/anular-factura
//   Boleta: POST /api/v3/daily-summary (resumen diario)
//   https://docs.apisunat.pe/facturacion/anular-comprobante/anular-boleta
//
// Seguridad: el token solo viaja en el encabezado Authorization. No se
// registra en consola, no se guarda en la base de datos, no se devuelve al
// navegador y se elimina de cualquier texto que se vaya a guardar.

import { APISUNAT_URL_PRUEBAS, type ConfiguracionApisunat } from '../configuracion.ts';

/** Estados de comprobante que documenta APISUNAT en `payload.estado`. */
export const ESTADOS_APISUNAT = ['ACEPTADO', 'PENDIENTE', 'RECHAZADO'] as const;
export type EstadoApisunat = (typeof ESTADOS_APISUNAT)[number];

/** Recursos del comprobante que devuelve APISUNAT, si están disponibles. */
export interface RecursosApisunat {
  hash: string | null;
  xml: string | null;
  cdr: string | null;
  /** Enlaces PDF por formato (p. ej. `ticket`, `a4`), tal como llegan. */
  pdf: Record<string, string>;
}

export type ResultadoLlamada =
  /** Hubo respuesta HTTP. `cuerpo` es el JSON recibido (o null si no era JSON). */
  | {
      tipo: 'respuesta';
      http: number;
      exito: boolean;
      /** Valor de `success` tal como llegó (null si la respuesta no lo trae). */
      success: boolean | null;
      mensaje: string | null;
      estado: string | null;
      recursos: RecursosApisunat;
      cuerpoGuardable: string;
      duracionMs: number;
    }
  /** No hubo respuesta: tiempo de espera agotado o falla de red. */
  | { tipo: 'sin_respuesta'; motivo: string; duracionMs: number };

const MAX_GUARDADO = 20_000;

/** Quita el token de un texto antes de guardarlo o mostrarlo. */
function ocultarSecretos(texto: string, token: string): string {
  return token ? texto.split(token).join('[oculto]') : texto;
}

function textoOpcional(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() !== '' ? valor : null;
}

function leerRecursos(payload: unknown): RecursosApisunat {
  const p = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const pdf: Record<string, string> = {};
  if (p.pdf && typeof p.pdf === 'object' && !Array.isArray(p.pdf)) {
    for (const [formato, url] of Object.entries(p.pdf as Record<string, unknown>)) {
      if (typeof url === 'string' && /^https:\/\//.test(url)) pdf[formato] = url;
    }
  }
  const url = (v: unknown) => {
    const t = textoOpcional(v);
    return t && /^https:\/\//.test(t) ? t : null;
  };
  return { hash: textoOpcional(p.hash), xml: url(p.xml), cdr: url(p.cdr), pdf };
}

function describirFalla(error: unknown, tiempoEsperaMs: number): string {
  const nombre = (error as { name?: string } | null)?.name;
  if (nombre === 'TimeoutError' || nombre === 'AbortError') {
    return `APISUNAT no respondió en ${Math.round(tiempoEsperaMs / 1000)} s (tiempo de espera agotado).`;
  }
  // Solo el código de error de red (p. ej. ENOTFOUND, ECONNRESET): nunca la URL,
  // los encabezados ni el cuerpo de la petición.
  const codigo = (error as { cause?: { code?: unknown } } | null)?.cause?.code;
  return `No se pudo comunicar con APISUNAT${typeof codigo === 'string' ? ` (${codigo})` : ''}.`;
}

async function llamar(
  config: ConfiguracionApisunat,
  ruta: '/api/v3/documents' | '/api/v3/status' | '/api/v3/voided' | '/api/v3/daily-summary',
  cuerpo: unknown,
): Promise<ResultadoLlamada> {
  const inicio = Date.now();
  let respuesta: Response;
  let texto: string;
  try {
    respuesta = await fetch(`${APISUNAT_URL_PRUEBAS}${ruta}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
      body: JSON.stringify(cuerpo),
      redirect: 'error',
      signal: AbortSignal.timeout(config.tiempoEsperaMs),
    });
    texto = await respuesta.text();
  } catch (error) {
    return { tipo: 'sin_respuesta', motivo: describirFalla(error, config.tiempoEsperaMs), duracionMs: Date.now() - inicio };
  }

  const duracionMs = Date.now() - inicio;
  let json: Record<string, unknown> | null = null;
  try {
    const valor: unknown = JSON.parse(texto);
    if (valor && typeof valor === 'object' && !Array.isArray(valor)) json = valor as Record<string, unknown>;
  } catch {
    json = null;
  }

  const guardable = ocultarSecretos(texto, config.token);
  const cuerpoGuardable =
    guardable.length > MAX_GUARDADO ? `${guardable.slice(0, MAX_GUARDADO)}… [respuesta recortada]` : guardable;
  const payload = json?.payload;
  const estado =
    payload && typeof payload === 'object' && !Array.isArray(payload)
      ? textoOpcional((payload as Record<string, unknown>).estado)
      : null;

  return {
    tipo: 'respuesta',
    http: respuesta.status,
    exito: json?.success === true,
    success: typeof json?.success === 'boolean' ? json.success : null,
    mensaje: json ? (textoOpcional(json.message) && ocultarSecretos(json.message as string, config.token)) : null,
    estado: estado?.toUpperCase() ?? null,
    recursos: leerRecursos(payload),
    cuerpoGuardable,
    duracionMs,
  };
}

/** Emite una boleta o factura: POST /api/v3/documents. */
export function enviarComprobante(config: ConfiguracionApisunat, solicitud: object): Promise<ResultadoLlamada> {
  return llamar(config, '/api/v3/documents', solicitud);
}

/** Consulta el estado de un comprobante por documento, serie y número: POST /api/v3/status. */
export function consultarComprobante(
  config: ConfiguracionApisunat,
  consulta: { documento: 'boleta' | 'factura'; serie: string; numero: number },
): Promise<ResultadoLlamada> {
  return llamar(config, '/api/v3/status', consulta);
}

/** Anula una factura: comunicación de baja, POST /api/v3/voided. */
export function enviarComunicacionBaja(config: ConfiguracionApisunat, solicitud: object): Promise<ResultadoLlamada> {
  return llamar(config, '/api/v3/voided', solicitud);
}

/** Anula una boleta: resumen diario con `accion_resumen: "anular"`, POST /api/v3/daily-summary. */
export function enviarResumenDiario(config: ConfiguracionApisunat, solicitud: object): Promise<ResultadoLlamada> {
  return llamar(config, '/api/v3/daily-summary', solicitud);
}
