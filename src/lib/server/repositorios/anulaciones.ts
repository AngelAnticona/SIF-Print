// HU0015: anulación de comprobantes con APISUNAT, SOLO en su ambiente de pruebas.
//
// Mecanismos documentados por APISUNAT (sección «Anular comprobante»,
// https://docs.apisunat.pe/facturacion/anular-comprobante):
// - Factura: comunicación de baja, POST /api/v3/voided
//     { documento: "comunicacion_baja", motivo, documento_afectado: { documento: "factura", serie, numero } }
// - Boleta: resumen diario, POST /api/v3/daily-summary
//     { documento: "resumen_diario", documentos_afectados: [{ accion_resumen: "anular", documento: "boleta", serie, numero }] }
// - Plazo: la documentación indica que con esta API se anula un comprobante
//   «emitido hasta 3 días atrás»; después corresponde una nota de crédito.
//   (La página de boleta menciona 5 días; se aplica el plazo más estricto, 3.)
// - Respuesta: { success, message, payload: { estado: ACEPTADO | PENDIENTE, hash, xml, cdr } }.
//   La documentación NO describe cómo consultar después el estado de una
//   anulación ni un estado «ANULADO»: no se inventa. Solo se adopta el estado
//   que devuelve la propia solicitud de anulación.
//
// Reglas:
// - Solo comprobantes de APISUNAT aceptados y dentro del plazo. Los registros
//   del simulador anterior no existen en APISUNAT y no se pueden anular.
// - La anulación NO toca la venta, el pago, el stock ni el comprobante
//   original: se guarda aparte (tabla `comprobante_anulaciones`) con cada
//   llamada y su respuesta real (tabla `anulacion_envios`).
// - Un comprobante tiene como máximo una anulación en curso o aceptada (índice
//   único). Si ya está anulado, se informa y no se envía nada.
// - Sin respuesta (tiempo agotado, red, HTTP 5xx): NUNCA se marca como anulado.
//   Queda «sin respuesta»: primero se verifica en APISUNAT (POST /api/v3/status)
//   y recién después se permite reintentar, reenviando EXACTAMENTE la misma
//   solicitud. Si APISUNAT ya la había recibido, rechazará el duplicado y el
//   estado sigue por confirmar (no se da por anulado ni por rechazado).
// - La llamada HTTP va fuera de las transacciones; antes y después se guarda
//   todo en transacciones `immediate`. Cada paso queda en la auditoría.

import type Database from 'better-sqlite3';
import { ErrorNoEncontrado, esConflictoUnico, obtenerDb } from '../db/conexion.ts';
import { configuracionApisunat, type ConfiguracionApisunat } from '../configuracion.ts';
import {
  consultarComprobante as consultarEnApisunat,
  enviarComunicacionBaja,
  enviarResumenDiario,
  type ResultadoLlamada,
} from '../apisunat/cliente.ts';
import { fechaHoraLima } from '../apisunat/solicitud.ts';
import { numeroComprobante } from './ventas.ts';
import { registrarAuditoria } from './auditoria.ts';
import type {
  Anulacion,
  EstadoAnulacion,
  EstadoComprobante,
  LlamadaAnulacion,
  MecanismoAnulacion,
  ProveedorComprobante,
  TipoComprobante,
} from '../../tipos.ts';

/** Días desde la fecha de emisión en que APISUNAT permite anular con esta API. */
export const PLAZO_ANULACION_DIAS = 3;
export const MOTIVO_MAXIMO = 100;
/** Tras este tiempo, una solicitud que quedó «en curso» (p. ej. por un corte) se trata como sin respuesta. */
const EN_CURSO_SEGUNDOS = 120;

export type MotivoErrorAnulacion =
  | 'NO_CONFIGURADA'
  | 'NO_ELEGIBLE'
  | 'YA_ANULADO'
  | 'EN_CURSO'
  | 'POR_VERIFICAR'
  | 'NO_REINTENTABLE'
  | 'NO_VERIFICABLE';

/** La acción no se puede hacer; no se envió nada a APISUNAT. */
export class ErrorAnulacion extends Error {
  codigo: MotivoErrorAnulacion;

  constructor(codigo: MotivoErrorAnulacion, mensaje: string) {
    super(mensaje);
    this.name = 'ErrorAnulacion';
    this.codigo = codigo;
  }
}

interface DatosElegibilidad {
  proveedor: ProveedorComprobante;
  estado: EstadoComprobante;
  tipo: TipoComprobante;
  numero: string;
  fechaEmision: string | null;
}

/** Días entre dos fechas AAAA-MM-DD. */
function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

/**
 * Comprueba si APISUNAT admite anular el comprobante (sin mirar anulaciones
 * previas). Devuelve null si es elegible o el motivo por el que no lo es.
 */
export function motivoNoElegible(c: DatosElegibilidad, hoy = fechaHoraLima().fecha): string | null {
  if (c.proveedor !== 'apisunat') {
    return `${c.numero} es un registro del simulador anterior: no existe en APISUNAT y no se puede anular allí.`;
  }
  if (c.estado !== 'aceptado') {
    return `${c.numero} no está aceptado por APISUNAT (estado: ${c.estado}). Solo se puede anular un comprobante aceptado.`;
  }
  if (!c.fechaEmision) return `${c.numero} no tiene fecha de emisión registrada.`;
  const dias = diasEntre(c.fechaEmision, hoy);
  if (dias > PLAZO_ANULACION_DIAS) {
    return (
      `${c.numero} se emitió el ${c.fechaEmision} (hace ${dias} días). APISUNAT solo permite anularlo con esta API ` +
      `hasta ${PLAZO_ANULACION_DIAS} días después de su emisión; pasado ese plazo corresponde una nota de crédito, ` +
      'que SIF-Print aún no emite.'
    );
  }
  return null;
}

/** Cuerpo de la anulación, tal como lo muestran los ejemplos oficiales. */
function construirSolicitud(
  tipo: TipoComprobante,
  serie: string,
  correlativo: number,
  motivo: string,
): { mecanismo: MecanismoAnulacion; solicitud: Record<string, unknown> } {
  if (tipo === 'factura') {
    return {
      mecanismo: 'comunicacion_baja',
      solicitud: {
        documento: 'comunicacion_baja',
        motivo,
        documento_afectado: { documento: 'factura', serie, numero: String(correlativo) },
      },
    };
  }
  return {
    mecanismo: 'resumen_diario',
    solicitud: {
      documento: 'resumen_diario',
      documentos_afectados: [{ accion_resumen: 'anular', documento: 'boleta', serie, numero: String(correlativo) }],
    },
  };
}

function exigirConfiguracion(): ConfiguracionApisunat {
  const estado = configuracionApisunat();
  if (!estado.configurada) {
    throw new ErrorAnulacion(
      'NO_CONFIGURADA',
      `La integración con APISUNAT no está configurada. Falta configurar en el servidor: ${estado.faltantes.join(', ')}. ` +
        'No se envió la anulación.',
    );
  }
  return estado.config;
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

interface FilaAnulacion {
  id: number;
  comprobante_id: number;
  mecanismo: MecanismoAnulacion;
  motivo: string;
  estado: EstadoAnulacion;
  solicitud_json: string;
  estado_proveedor: string | null;
  mensaje_proveedor: string | null;
  hash: string | null;
  xml_url: string | null;
  cdr_url: string | null;
  intentos_envio: number;
  en_curso: number;
  usuario_nombre: string;
  creado_en: string;
  respondido_en: string | null;
}

/** true si, después del último envío, hubo una verificación con respuesta de APISUNAT. */
function verificadaTrasUltimoEnvio(db: Database.Database, anulacionId: number): boolean {
  const fila = db
    .prepare(
      `SELECT (SELECT max(id) FROM anulacion_envios WHERE anulacion_id = @id AND operacion = 'envio') AS envio,
              (SELECT max(id) FROM anulacion_envios
                WHERE anulacion_id = @id AND operacion = 'verificacion' AND resultado = 'consultado') AS verificacion`,
    )
    .get({ id: anulacionId }) as { envio: number | null; verificacion: number | null };
  return fila.verificacion !== null && (fila.envio === null || fila.verificacion > fila.envio);
}

export function anulacionesDeComprobante(comprobanteId: number): Anulacion[] {
  const db = obtenerDb();
  const filas = db
    .prepare(
      `SELECT a.id, a.comprobante_id, a.mecanismo, a.motivo, a.estado, a.solicitud_json, a.estado_proveedor,
              a.mensaje_proveedor, a.hash, a.xml_url, a.cdr_url, a.intentos_envio,
              (a.enviando_desde IS NOT NULL AND a.enviando_desde > datetime('now', '-${EN_CURSO_SEGUNDOS} seconds')) AS en_curso,
              u.nombre AS usuario_nombre, datetime(a.creado_en, 'localtime') AS creado_en,
              datetime(a.respondido_en, 'localtime') AS respondido_en
         FROM comprobante_anulaciones a JOIN usuarios u ON u.id = a.usuario_id
        WHERE a.comprobante_id = ? ORDER BY a.id DESC`,
    )
    .all(comprobanteId) as FilaAnulacion[];
  const llamadas = db.prepare(
    `SELECT e.id, e.operacion, e.http_estado, e.resultado, e.estado_proveedor, e.mensaje, e.respuesta_json,
            e.duracion_ms, u.nombre AS usuario_nombre, datetime(e.creado_en, 'localtime') AS creado_en
       FROM anulacion_envios e JOIN usuarios u ON u.id = e.usuario_id
      WHERE e.anulacion_id = ? ORDER BY e.id DESC`,
  );
  return filas.map((f) => ({
    id: f.id,
    mecanismo: f.mecanismo,
    motivo: f.motivo,
    estado: f.estado,
    estadoProveedor: f.estado_proveedor,
    mensajeProveedor: f.mensaje_proveedor,
    hash: f.hash,
    xmlUrl: f.xml_url,
    cdrUrl: f.cdr_url,
    intentosEnvio: f.intentos_envio,
    enCurso: f.en_curso === 1,
    reintentable: f.estado === 'sin_respuesta' && f.en_curso !== 1 && verificadaTrasUltimoEnvio(db, f.id),
    usuarioNombre: f.usuario_nombre,
    creadoEn: f.creado_en,
    respondidoEn: f.respondido_en,
    solicitudJson: f.solicitud_json,
    llamadas: (
      llamadas.all(f.id) as {
        id: number;
        operacion: LlamadaAnulacion['operacion'];
        http_estado: number | null;
        resultado: LlamadaAnulacion['resultado'];
        estado_proveedor: string | null;
        mensaje: string | null;
        respuesta_json: string | null;
        duracion_ms: number | null;
        usuario_nombre: string;
        creado_en: string;
      }[]
    ).map((l) => ({
      id: l.id,
      operacion: l.operacion,
      httpEstado: l.http_estado,
      resultado: l.resultado,
      estadoProveedor: l.estado_proveedor,
      mensaje: l.mensaje,
      respuestaJson: l.respuesta_json,
      duracionMs: l.duracion_ms,
      usuarioNombre: l.usuario_nombre,
      creadoEn: l.creado_en,
    })),
  }));
}

// ---------------------------------------------------------------------------
// Interpretación y registro de las respuestas
// ---------------------------------------------------------------------------

type Conclusion = LlamadaAnulacion['resultado'];

/**
 * Qué significa la respuesta a un ENVÍO de anulación:
 * - HTTP 2xx, `success` no falso y estado ACEPTADO / PENDIENTE / RECHAZADO → ese estado.
 *   (El ejemplo oficial del resumen diario no trae `success`; por eso solo se
 *   descarta si llega explícitamente en false.)
 * - HTTP 2xx con `success: true` sin estado reconocido → pendiente (APISUNAT la recibió).
 * - HTTP 4xx o `success: false` → rechazada: APISUNAT no la procesó. En un
 *   REINTENTO, en cambio, sigue sin respuesta: el rechazo puede deberse a que
 *   la primera solicitud sí llegó, y no se puede afirmar ni negar la anulación.
 * - Sin respuesta, HTTP 5xx o respuesta ilegible → sin_respuesta.
 */
function interpretarEnvio(
  r: ResultadoLlamada,
  esReintento: boolean,
): { estado: EstadoAnulacion; conclusion: Conclusion; mensaje: string | null } {
  if (r.tipo === 'sin_respuesta') return { estado: 'sin_respuesta', conclusion: 'sin_respuesta', mensaje: r.motivo };
  const ok2xx = r.http >= 200 && r.http < 300;
  if (ok2xx && r.success !== false) {
    if (r.estado === 'ACEPTADO') return { estado: 'aceptada', conclusion: 'aceptada', mensaje: r.mensaje };
    if (r.estado === 'PENDIENTE') return { estado: 'pendiente', conclusion: 'pendiente', mensaje: r.mensaje };
    if (r.estado === 'RECHAZADO') {
      return {
        estado: 'rechazada',
        conclusion: 'rechazada',
        mensaje: r.mensaje ?? 'APISUNAT devolvió el estado RECHAZADO sin mensaje.',
      };
    }
    if (r.success === true) {
      return {
        estado: 'pendiente',
        conclusion: 'pendiente',
        mensaje:
          `APISUNAT recibió la anulación pero no devolvió un estado reconocido${r.estado ? ` («${r.estado}»)` : ''}.` +
          (r.mensaje ? ` Mensaje: ${r.mensaje}` : ''),
      };
    }
  }
  if ((r.http >= 400 && r.http < 500) || (ok2xx && r.success === false)) {
    const texto = r.mensaje ?? `APISUNAT no procesó la anulación (HTTP ${r.http}) y no envió un mensaje.`;
    if (esReintento) {
      return {
        estado: 'sin_respuesta',
        conclusion: 'error',
        mensaje:
          `APISUNAT rechazó el reintento: «${texto}». Es posible que la primera solicitud sí se haya recibido; ` +
          'revisa el comprobante en la plataforma de pruebas de APISUNAT antes de volver a intentarlo.',
      };
    }
    return { estado: 'rechazada', conclusion: 'rechazada', mensaje: texto };
  }
  return {
    estado: 'sin_respuesta',
    conclusion: 'sin_respuesta',
    mensaje: `Respuesta no válida de APISUNAT (HTTP ${r.http}): no se sabe si recibió la anulación. Verifica antes de reintentar.`,
  };
}

function guardarLlamada(
  db: Database.Database,
  anulacionId: number,
  operacion: LlamadaAnulacion['operacion'],
  r: ResultadoLlamada,
  conclusion: Conclusion,
  mensaje: string | null,
  usuarioId: number,
): void {
  const respuesta = r.tipo === 'respuesta' ? r : null;
  db.prepare(
    `INSERT INTO anulacion_envios
       (anulacion_id, operacion, http_estado, resultado, estado_proveedor, mensaje, respuesta_json, duracion_ms, usuario_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    anulacionId,
    operacion,
    respuesta?.http ?? null,
    conclusion,
    respuesta?.estado ?? null,
    mensaje,
    respuesta?.cuerpoGuardable ?? null,
    r.duracionMs,
    usuarioId,
  );
}

const ETIQUETA_RESULTADO: Record<EstadoAnulacion, string> = {
  enviando: 'en curso',
  pendiente: 'pendiente según APISUNAT',
  aceptada: 'aceptada por APISUNAT (pruebas)',
  rechazada: 'no procesada / rechazada por APISUNAT; el comprobante no quedó anulado',
  sin_respuesta: 'sin respuesta; por verificar',
};

/** Guarda el resultado de un envío (solicitud o reintento) y su evento de auditoría. */
function aplicarEnvio(
  anulacionId: number,
  r: ResultadoLlamada,
  esReintento: boolean,
  usuarioId: number,
): EstadoAnulacion {
  const db = obtenerDb();
  const { estado, conclusion, mensaje } = interpretarEnvio(r, esReintento);
  db.transaction(() => {
    guardarLlamada(db, anulacionId, 'envio', r, conclusion, mensaje, usuarioId);
    const respuesta = r.tipo === 'respuesta' ? r : null;
    const conRecursos = estado === 'aceptada' || estado === 'pendiente' || conclusion === 'rechazada';
    db.prepare(
      `UPDATE comprobante_anulaciones
          SET estado = @estado,
              enviando_desde = NULL,
              estado_proveedor = coalesce(@estadoProveedor, estado_proveedor),
              mensaje_proveedor = coalesce(@mensaje, mensaje_proveedor),
              hash = coalesce(@hash, hash),
              xml_url = coalesce(@xml, xml_url),
              cdr_url = coalesce(@cdr, cdr_url),
              respondido_en = CASE WHEN @estado IN ('aceptada', 'rechazada', 'pendiente') THEN datetime('now') ELSE respondido_en END,
              actualizado_en = datetime('now')
        WHERE id = @id`,
    ).run({
      id: anulacionId,
      estado,
      estadoProveedor: respuesta?.estado ?? null,
      mensaje,
      hash: conRecursos ? (respuesta?.recursos.hash ?? null) : null,
      xml: conRecursos ? (respuesta?.recursos.xml ?? null) : null,
      cdr: conRecursos ? (respuesta?.recursos.cdr ?? null) : null,
    });

    const a = db
      .prepare(
        `SELECT a.comprobante_id, a.motivo, a.mecanismo, k.serie, k.correlativo, k.venta_id
           FROM comprobante_anulaciones a JOIN comprobantes k ON k.id = a.comprobante_id WHERE a.id = ?`,
      )
      .get(anulacionId) as {
      comprobante_id: number;
      motivo: string;
      mecanismo: MecanismoAnulacion;
      serie: string;
      correlativo: number;
      venta_id: number;
    };
    const numero = numeroComprobante(a.serie, a.correlativo);
    registrarAuditoria(db, {
      usuarioId,
      accion: esReintento ? 'comprobante.anular_reintentar' : 'comprobante.anular',
      entidad: 'comprobante',
      entidadId: a.comprobante_id,
      descripcion:
        `${esReintento ? 'Reintento de anulación' : 'Solicitud de anulación'} de ${numero} ` +
        `(${a.mecanismo === 'comunicacion_baja' ? 'comunicación de baja' : 'resumen diario'}, APISUNAT pruebas) · ` +
        `motivo: ${a.motivo} · resultado: ${ETIQUETA_RESULTADO[estado]}` +
        (respuesta?.http ? ` · HTTP ${respuesta.http}` : '') +
        (mensaje ? ` · ${mensaje}` : ''),
      detalle: {
        anulacionId,
        ventaId: a.venta_id,
        numero,
        mecanismo: a.mecanismo,
        motivo: a.motivo,
        http: respuesta?.http ?? null,
        estadoProveedor: respuesta?.estado ?? null,
        estadoResultante: estado,
      },
    });
  }).immediate();
  return estado;
}

// ---------------------------------------------------------------------------
// Acciones
// ---------------------------------------------------------------------------

interface FilaComprobanteAnulable {
  id: number;
  proveedor: ProveedorComprobante;
  tipo: TipoComprobante;
  serie: string;
  correlativo: number;
  estado: EstadoComprobante;
  fecha_emision: string | null;
}

function leerComprobante(db: Database.Database, id: number): FilaComprobanteAnulable {
  const fila = db
    .prepare('SELECT id, proveedor, tipo, serie, correlativo, estado, fecha_emision FROM comprobantes WHERE id = ?')
    .get(id) as FilaComprobanteAnulable | undefined;
  if (!fila) throw new ErrorNoEncontrado('comprobante');
  return fila;
}

/** Última anulación que no fue rechazada (en curso o aceptada), si la hay. */
function anulacionVigente(
  db: Database.Database,
  comprobanteId: number,
): { id: number; estado: EstadoAnulacion; en_curso: number; solicitud_json: string; mecanismo: MecanismoAnulacion } | undefined {
  return db
    .prepare(
      `SELECT id, estado, solicitud_json, mecanismo,
              (enviando_desde IS NOT NULL AND enviando_desde > datetime('now', '-${EN_CURSO_SEGUNDOS} seconds')) AS en_curso
         FROM comprobante_anulaciones WHERE comprobante_id = ? AND estado <> 'rechazada' ORDER BY id DESC`,
    )
    .get(comprobanteId) as
    | { id: number; estado: EstadoAnulacion; en_curso: number; solicitud_json: string; mecanismo: MecanismoAnulacion }
    | undefined;
}

function errorPorVigente(numero: string, vigente: { estado: EstadoAnulacion; en_curso: number }): ErrorAnulacion {
  if (vigente.estado === 'aceptada') {
    return new ErrorAnulacion('YA_ANULADO', `${numero} ya fue anulado: APISUNAT aceptó su anulación. No se envió otra.`);
  }
  if (vigente.en_curso === 1) {
    return new ErrorAnulacion('EN_CURSO', `Ya hay una solicitud de anulación en curso para ${numero}. Espera un momento.`);
  }
  if (vigente.estado === 'pendiente') {
    return new ErrorAnulacion(
      'EN_CURSO',
      `La anulación de ${numero} ya fue recibida por APISUNAT y está pendiente. No se envió otra para no duplicarla.`,
    );
  }
  return new ErrorAnulacion(
    'POR_VERIFICAR',
    `La anulación anterior de ${numero} quedó sin respuesta. Verifica su estado y, si corresponde, reinténtala; ` +
      'no se envía una solicitud nueva para no duplicarla.',
  );
}

/**
 * Solicita la anulación de un comprobante en APISUNAT (ambiente de pruebas).
 * 1. Transacción: valida que exista, que no tenga una anulación en curso o
 *    aceptada y que sea elegible; guarda la solicitud en estado `enviando`.
 * 2. Envía la solicitud y guarda la respuesta real y el evento de auditoría.
 */
export async function solicitarAnulacion(
  comprobanteId: number,
  motivo: string,
  usuarioId: number,
): Promise<{ estado: EstadoAnulacion; numero: string; mensaje: string | null }> {
  const config = exigirConfiguracion();
  const db = obtenerDb();

  let reserva: { anulacionId: number; solicitud: Record<string, unknown>; mecanismo: MecanismoAnulacion; numero: string };
  try {
    reserva = db
      .transaction(() => {
        const c = leerComprobante(db, comprobanteId);
        const numero = numeroComprobante(c.serie, c.correlativo);
        const vigente = anulacionVigente(db, comprobanteId);
        if (vigente) throw errorPorVigente(numero, vigente);
        const problema = motivoNoElegible({
          proveedor: c.proveedor,
          estado: c.estado,
          tipo: c.tipo,
          numero,
          fechaEmision: c.fecha_emision,
        });
        if (problema) throw new ErrorAnulacion('NO_ELEGIBLE', `No se envió la anulación. ${problema}`);

        const { mecanismo, solicitud } = construirSolicitud(c.tipo, c.serie, c.correlativo, motivo);
        const { lastInsertRowid } = db
          .prepare(
            `INSERT INTO comprobante_anulaciones
               (comprobante_id, mecanismo, motivo, estado, solicitud_json, enviando_desde, usuario_id)
             VALUES (?, ?, ?, 'enviando', ?, datetime('now'), ?)`,
          )
          .run(comprobanteId, mecanismo, motivo, JSON.stringify(solicitud), usuarioId);
        return { anulacionId: Number(lastInsertRowid), solicitud, mecanismo, numero };
      })
      .immediate();
  } catch (error) {
    if (esConflictoUnico(error)) {
      throw new ErrorAnulacion('EN_CURSO', 'Ya hay una anulación en curso o aceptada para este comprobante. No se envió otra.');
    }
    throw error;
  }

  const enviar = reserva.mecanismo === 'comunicacion_baja' ? enviarComunicacionBaja : enviarResumenDiario;
  const resultado = await enviar(config, reserva.solicitud);
  const estado = aplicarEnvio(reserva.anulacionId, resultado, false, usuarioId);
  return { estado, numero: reserva.numero, mensaje: interpretarEnvio(resultado, false).mensaje };
}

/**
 * Verifica en APISUNAT una anulación pendiente o sin respuesta consultando el
 * comprobante (POST /api/v3/status, el único mecanismo de consulta
 * documentado). La respuesta real se guarda y se muestra, pero NO cambia el
 * estado de la anulación: APISUNAT no documenta cómo informa una anulación en
 * esa consulta. Una verificación con respuesta habilita el reintento de una
 * anulación sin respuesta.
 */
export async function verificarAnulacion(
  comprobanteId: number,
  usuarioId: number,
): Promise<{ numero: string; respondio: boolean; estadoProveedor: string | null; mensaje: string | null }> {
  const config = exigirConfiguracion();
  const db = obtenerDb();

  const datos = db
    .transaction(() => {
      const c = leerComprobante(db, comprobanteId);
      const numero = numeroComprobante(c.serie, c.correlativo);
      const vigente = anulacionVigente(db, comprobanteId);
      if (!vigente || vigente.estado === 'aceptada') {
        throw new ErrorAnulacion('NO_VERIFICABLE', `${numero} no tiene una anulación pendiente o sin respuesta que verificar.`);
      }
      if (vigente.en_curso === 1) {
        throw new ErrorAnulacion('EN_CURSO', `Hay una solicitud en curso para ${numero}. Espera un momento.`);
      }
      // Un envío que quedó «enviando» (servidor caído a mitad) se trata como sin respuesta.
      db.prepare(
        `UPDATE comprobante_anulaciones
            SET enviando_desde = datetime('now'),
                estado = CASE WHEN estado = 'enviando' THEN 'sin_respuesta' ELSE estado END,
                mensaje_proveedor = CASE WHEN estado = 'enviando' THEN 'El envío anterior se interrumpió sin respuesta.'
                                         ELSE mensaje_proveedor END
          WHERE id = ?`,
      ).run(vigente.id);
      return { anulacionId: vigente.id, numero, tipo: c.tipo, serie: c.serie, correlativo: c.correlativo };
    })
    .immediate();

  const r = await consultarEnApisunat(config, { documento: datos.tipo, serie: datos.serie, numero: datos.correlativo });
  const respondio = r.tipo === 'respuesta' && r.http < 500;
  const conclusion: Conclusion = r.tipo === 'sin_respuesta' ? 'sin_respuesta' : respondio ? 'consultado' : 'error';
  const mensaje = r.tipo === 'sin_respuesta' ? r.motivo : r.mensaje;

  db.transaction(() => {
    guardarLlamada(db, datos.anulacionId, 'verificacion', r, conclusion, mensaje, usuarioId);
    db.prepare(`UPDATE comprobante_anulaciones SET enviando_desde = NULL, actualizado_en = datetime('now') WHERE id = ?`).run(
      datos.anulacionId,
    );
    registrarAuditoria(db, {
      usuarioId,
      accion: 'comprobante.anular_verificar',
      entidad: 'comprobante',
      entidadId: comprobanteId,
      descripcion:
        `Verificación en APISUNAT (pruebas) de la anulación de ${datos.numero} · ` +
        (r.tipo === 'sin_respuesta'
          ? `sin respuesta: ${r.motivo}`
          : `HTTP ${r.http}${r.estado ? ` · estado del comprobante: ${r.estado}` : ''}${mensaje ? ` · ${mensaje}` : ''}`),
      detalle: {
        anulacionId: datos.anulacionId,
        numero: datos.numero,
        http: r.tipo === 'respuesta' ? r.http : null,
        estadoProveedor: r.tipo === 'respuesta' ? r.estado : null,
      },
    });
  }).immediate();

  return { numero: datos.numero, respondio, estadoProveedor: r.tipo === 'respuesta' ? r.estado : null, mensaje };
}

/**
 * Reintenta una anulación que quedó sin respuesta, solo si después del último
 * envío ya se verificó con APISUNAT. Reenvía EXACTAMENTE la misma solicitud.
 */
export async function reintentarAnulacion(
  comprobanteId: number,
  usuarioId: number,
): Promise<{ estado: EstadoAnulacion; numero: string; mensaje: string | null }> {
  const config = exigirConfiguracion();
  const db = obtenerDb();

  const datos = db
    .transaction(() => {
      const c = leerComprobante(db, comprobanteId);
      const numero = numeroComprobante(c.serie, c.correlativo);
      const vigente = anulacionVigente(db, comprobanteId);
      if (!vigente || vigente.estado !== 'sin_respuesta') {
        if (vigente) throw errorPorVigente(numero, vigente);
        throw new ErrorAnulacion('NO_REINTENTABLE', `${numero} no tiene una anulación sin respuesta que reintentar.`);
      }
      if (vigente.en_curso === 1) {
        throw new ErrorAnulacion('EN_CURSO', `Hay una solicitud en curso para ${numero}. Espera un momento.`);
      }
      if (!verificadaTrasUltimoEnvio(db, vigente.id)) {
        throw new ErrorAnulacion(
          'POR_VERIFICAR',
          `Antes de reintentar la anulación de ${numero}, verifica su estado en APISUNAT. No se envió nada.`,
        );
      }
      const problema = motivoNoElegible({
        proveedor: c.proveedor,
        estado: c.estado,
        tipo: c.tipo,
        numero,
        fechaEmision: c.fecha_emision,
      });
      if (problema) throw new ErrorAnulacion('NO_ELEGIBLE', `No se reintentó la anulación. ${problema}`);
      db.prepare(
        `UPDATE comprobante_anulaciones
            SET estado = 'enviando', enviando_desde = datetime('now'), intentos_envio = intentos_envio + 1,
                actualizado_en = datetime('now')
          WHERE id = ? AND estado = 'sin_respuesta'`,
      ).run(vigente.id);
      return { anulacionId: vigente.id, numero, mecanismo: vigente.mecanismo, solicitud: JSON.parse(vigente.solicitud_json) as object };
    })
    .immediate();

  const enviar = datos.mecanismo === 'comunicacion_baja' ? enviarComunicacionBaja : enviarResumenDiario;
  const resultado = await enviar(config, datos.solicitud);
  const estado = aplicarEnvio(datos.anulacionId, resultado, true, usuarioId);
  return { estado, numero: datos.numero, mensaje: interpretarEnvio(resultado, true).mensaje };
}
