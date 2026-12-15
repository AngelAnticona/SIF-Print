// Sprint 3: boletas y facturas electrónicas emitidas con APISUNAT, SOLO en su
// ambiente de pruebas (HU006 boleta, HU007 factura, HU008 validación).
//
// Reglas principales:
// - Un comprobante siempre nace de una venta ya registrada. Emitirlo no toca la
//   venta, el pago ni el stock (la venta los confirmó una sola vez).
// - Cada intento queda guardado (tabla `comprobantes`) y cada llamada a
//   APISUNAT con su respuesta (tabla `comprobante_envios`).
// - La llamada HTTP va FUERA de las transacciones: primero se reserva el
//   número y se marca `enviando`; luego se llama; al final se guarda el
//   resultado. Si el servidor se cae a mitad, el intento queda `enviando` y,
//   pasado un tiempo, se trata como `sin_respuesta`.
// - Sin respuesta (tiempo agotado, red): NUNCA se marca como aceptado. Antes de
//   reenviar se consulta a APISUNAT por serie y número; solo si no lo tiene se
//   reenvía exactamente la misma solicitud (mismo número). APISUNAT además
//   rechaza un número ya emitido, así que no se duplica el comprobante.
// - Los números no se reutilizan: cada intento nuevo toma el siguiente número
//   de la serie.
// - Solo se guardan los estados, mensajes y enlaces que devuelve APISUNAT.

import { ErrorNoEncontrado, esConflictoUnico, obtenerDb, patronContiene } from '../db/conexion.ts';
import { configuracionApisunat, type ConfiguracionApisunat } from '../configuracion.ts';
import { problemaParaFactura } from '../../documentos.ts';
import {
  ESTADOS_APISUNAT,
  consultarComprobante as consultarEnApisunat,
  enviarComprobante,
  type EstadoApisunat,
  type ResultadoLlamada,
} from '../apisunat/cliente.ts';
import { ErrorSolicitud, construirSolicitud, fechaHoraLima } from '../apisunat/solicitud.ts';
import { numeroComprobante } from './ventas.ts';
import { registrarAuditoria } from './auditoria.ts';
import { anulacionesDeComprobante } from './anulaciones.ts';
import type {
  Comprobante,
  EstadoAnulacion,
  EnvioComprobante,
  EstadoComprobante,
  LineaVenta,
  ProveedorComprobante,
  ResumenComprobante,
  TipoComprobante,
  TipoDocumento,
  ValidacionComprobante,
} from '../../tipos.ts';

/** Estados en los que una venta ya tiene un comprobante en curso o válido. */
export const ESTADOS_VIGENTES: EstadoComprobante[] = ['enviando', 'pendiente', 'aceptado', 'sin_respuesta'];

/** Tras este tiempo, una solicitud que quedó «en curso» (p. ej. por un corte) se puede consultar de nuevo. */
const EN_CURSO_SEGUNDOS = 120;

export type MotivoErrorComprobante =
  | 'NO_CONFIGURADA'
  | 'YA_EXISTE'
  | 'FACTURA_SIN_RUC'
  | 'DATOS_INVALIDOS'
  | 'NO_CONSULTABLE'
  | 'EN_CURSO';

/** La operación no se puede hacer; no se envió nada a APISUNAT. */
export class ErrorComprobante extends Error {
  codigo: MotivoErrorComprobante;
  comprobanteId: number | null;

  constructor(codigo: MotivoErrorComprobante, mensaje: string, comprobanteId: number | null = null) {
    super(mensaje);
    this.name = 'ErrorComprobante';
    this.codigo = codigo;
    this.comprobanteId = comprobanteId;
  }
}

interface FilaComprobante {
  id: number;
  venta_id: number;
  tipo: TipoComprobante;
  proveedor: ProveedorComprobante;
  ambiente: 'pruebas' | null;
  serie: string;
  correlativo: number;
  estado: EstadoComprobante;
  motivo_estado: string | null;
  respondido_en: string | null;
  en_curso: number;
  emisor_ruc: string;
  emisor_razon_social: string;
  emisor_direccion: string;
  cliente_tipo_documento: TipoDocumento;
  cliente_numero_documento: string;
  cliente_nombre: string;
  cliente_direccion: string | null;
  moneda: string;
  valor_venta_centimos: number;
  igv_centimos: number;
  total_centimos: number;
  simulado: number;
  reemplaza_id: number | null;
  creado_en: string;
  usuario_nombre: string;
  fecha_emision: string | null;
  hora_emision: string | null;
  solicitud_json: string | null;
  estado_proveedor: string | null;
  mensaje_proveedor: string | null;
  hash: string | null;
  xml_url: string | null;
  cdr_url: string | null;
  pdf_json: string | null;
  intentos_envio: number;
  consultado_en: string | null;
  anulacion_estado: EstadoAnulacion | null;
}

const SELECT_COMPROBANTE = `
  SELECT k.id, k.venta_id, k.tipo, k.proveedor, k.ambiente, k.serie, k.correlativo, k.estado, k.motivo_estado,
         datetime(k.respondido_en, 'localtime') AS respondido_en,
         (k.enviando_desde IS NOT NULL AND k.enviando_desde > datetime('now', '-${EN_CURSO_SEGUNDOS} seconds')) AS en_curso,
         k.emisor_ruc, k.emisor_razon_social, k.emisor_direccion,
         k.cliente_tipo_documento, k.cliente_numero_documento, k.cliente_nombre, k.cliente_direccion,
         k.moneda, k.valor_venta_centimos, k.igv_centimos, k.total_centimos, k.simulado, k.reemplaza_id,
         datetime(k.creado_en, 'localtime') AS creado_en, u.nombre AS usuario_nombre,
         k.fecha_emision, k.hora_emision, k.solicitud_json, k.estado_proveedor, k.mensaje_proveedor, k.hash,
         k.xml_url, k.cdr_url, k.pdf_json, k.intentos_envio, datetime(k.consultado_en, 'localtime') AS consultado_en,
         (SELECT a.estado FROM comprobante_anulaciones a WHERE a.comprobante_id = k.id
           ORDER BY a.id DESC LIMIT 1) AS anulacion_estado
    FROM comprobantes k
    JOIN usuarios u ON u.id = k.usuario_id`;

function aResumen(f: FilaComprobante): ResumenComprobante {
  return {
    id: f.id,
    ventaId: f.venta_id,
    tipo: f.tipo,
    numero: numeroComprobante(f.serie, f.correlativo),
    estado: f.estado,
    motivoEstado: f.motivo_estado,
    respondidoEn: f.respondido_en,
    clienteNombre: f.cliente_nombre,
    clienteDocumento: `${f.cliente_tipo_documento} ${f.cliente_numero_documento}`,
    totalCentimos: f.total_centimos,
    proveedor: f.proveedor,
    ambiente: f.ambiente,
    simulado: f.simulado === 1,
    creadoEn: f.creado_en,
    fechaEmision: f.fecha_emision,
    anulacionEstado: f.anulacion_estado,
  };
}

function lineasDeVenta(ventaId: number): LineaVenta[] {
  return obtenerDb()
    .prepare(
      `SELECT producto_id AS productoId, sku, nombre, cantidad,
              precio_unitario_centimos AS precioUnitarioCentimos, importe_centimos AS importeCentimos
         FROM venta_detalles WHERE venta_id = ? ORDER BY id`,
    )
    .all(ventaId) as LineaVenta[];
}

function leerPdf(json: string | null): Record<string, string> {
  if (!json) return {};
  try {
    const valor: unknown = JSON.parse(json);
    return valor && typeof valor === 'object' ? (valor as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function obtenerComprobante(id: number): Comprobante | null {
  const db = obtenerDb();
  const fila = db.prepare(`${SELECT_COMPROBANTE} WHERE k.id = ?`).get(id) as FilaComprobante | undefined;
  if (!fila) return null;
  const venta = db
    .prepare(
      `SELECT m.nombre AS metodo, datetime(v.creada_en, 'localtime') AS creada_en
         FROM ventas v JOIN metodos_pago m ON m.clave = v.metodo_pago WHERE v.id = ?`,
    )
    .get(fila.venta_id) as { metodo: string; creada_en: string };
  const reemplazo = db.prepare('SELECT id FROM comprobantes WHERE reemplaza_id = ? ORDER BY id DESC').get(id) as
    | { id: number }
    | undefined;

  const envios = (
    db
      .prepare(
        `SELECT e.id, e.operacion, e.http_estado, e.resultado, e.estado_proveedor, e.mensaje, e.respuesta_json,
                e.duracion_ms, u.nombre AS usuario_nombre, datetime(e.creado_en, 'localtime') AS creado_en
           FROM comprobante_envios e JOIN usuarios u ON u.id = e.usuario_id
          WHERE e.comprobante_id = ? ORDER BY e.id DESC`,
      )
      .all(id) as {
      id: number;
      operacion: EnvioComprobante['operacion'];
      http_estado: number | null;
      resultado: EnvioComprobante['resultado'];
      estado_proveedor: string | null;
      mensaje: string | null;
      respuesta_json: string | null;
      duracion_ms: number | null;
      usuario_nombre: string;
      creado_en: string;
    }[]
  ).map(
    (e): EnvioComprobante => ({
      id: e.id,
      operacion: e.operacion,
      httpEstado: e.http_estado,
      resultado: e.resultado,
      estadoProveedor: e.estado_proveedor,
      mensaje: e.mensaje,
      respuestaJson: e.respuesta_json,
      duracionMs: e.duracion_ms,
      usuarioNombre: e.usuario_nombre,
      creadoEn: e.creado_en,
    }),
  );

  const validaciones = (
    db
      .prepare(
        `SELECT cv.id, cv.resultado, cv.motivo, cv.escenario, cv.proveedor, cv.simulado, u.nombre AS usuario_nombre,
                datetime(cv.creado_en, 'localtime') AS creado_en
           FROM comprobante_validaciones cv JOIN usuarios u ON u.id = cv.usuario_id
          WHERE cv.comprobante_id = ? ORDER BY cv.id DESC`,
      )
      .all(id) as {
      id: number;
      resultado: ValidacionComprobante['resultado'];
      motivo: string | null;
      escenario: string;
      proveedor: string;
      simulado: number;
      usuario_nombre: string;
      creado_en: string;
    }[]
  ).map((v) => ({
    id: v.id,
    resultado: v.resultado,
    motivo: v.motivo,
    escenario: v.escenario,
    proveedor: v.proveedor,
    simulado: v.simulado === 1,
    usuarioNombre: v.usuario_nombre,
    creadoEn: v.creado_en,
  }));

  return {
    ...aResumen(fila),
    serie: fila.serie,
    correlativo: fila.correlativo,
    emisorRuc: fila.emisor_ruc,
    emisorRazonSocial: fila.emisor_razon_social,
    emisorDireccion: fila.emisor_direccion,
    clienteTipoDocumento: fila.cliente_tipo_documento,
    clienteNumeroDocumento: fila.cliente_numero_documento,
    clienteDireccion: fila.cliente_direccion,
    moneda: fila.moneda,
    valorVentaCentimos: fila.valor_venta_centimos,
    igvCentimos: fila.igv_centimos,
    usuarioNombre: fila.usuario_nombre,
    metodoPagoNombre: venta.metodo,
    ventaCreadaEn: venta.creada_en,
    reemplazaId: fila.reemplaza_id,
    reemplazadoPorId: reemplazo?.id ?? null,
    lineas: lineasDeVenta(fila.venta_id),
    horaEmision: fila.hora_emision,
    estadoProveedor: fila.estado_proveedor,
    mensajeProveedor: fila.mensaje_proveedor,
    hash: fila.hash,
    xmlUrl: fila.xml_url,
    cdrUrl: fila.cdr_url,
    pdf: leerPdf(fila.pdf_json),
    intentosEnvio: fila.intentos_envio,
    consultadoEn: fila.consultado_en,
    enCurso: fila.en_curso === 1,
    solicitudJson: fila.solicitud_json,
    envios,
    validaciones,
    anulaciones: anulacionesDeComprobante(id),
  };
}

/** Todos los comprobantes de una venta (el vigente y los intentos anteriores), del más reciente al más antiguo. */
export function comprobantesDeVenta(ventaId: number): ResumenComprobante[] {
  return (
    obtenerDb().prepare(`${SELECT_COMPROBANTE} WHERE k.venta_id = ? ORDER BY k.id DESC`).all(ventaId) as FilaComprobante[]
  ).map(aResumen);
}

/** Filtros del listado (HU0011). Fechas locales AAAA-MM-DD, inclusive. */
export interface FiltrosComprobantes {
  /** Serie y número, completo o en parte (p. ej. «B001-1» o «B001»). */
  numero?: string;
  desde?: string;
  hasta?: string;
  /** Nombre o razón social del cliente, en parte. */
  cliente?: string;
  /** DNI o RUC del cliente, completo o en parte. */
  documento?: string;
  estado?: EstadoComprobante;
  /** anulado: anulación aceptada; en_curso: enviando, pendiente o sin respuesta; ninguna: nunca se anuló con éxito ni está en curso. */
  anulacion?: 'anulado' | 'en_curso' | 'ninguna';
  proveedor?: ProveedorComprobante;
  /** Solo los de ventas de este vendedor. */
  usuarioId?: number;
  limite?: number;
}

const ULTIMA_ANULACION = `(SELECT a.estado FROM comprobante_anulaciones a WHERE a.comprobante_id = k.id ORDER BY a.id DESC LIMIT 1)`;

/**
 * HU0011: listado de comprobantes (APISUNAT y registros del simulador anterior)
 * con filtros por número, fecha de emisión o rango, cliente, DNI/RUC, estado,
 * anulación y origen. La fecha es la de emisión enviada a APISUNAT; en los
 * registros del simulador, la fecha local en que se generaron.
 */
export function listarComprobantes(filtros: FiltrosComprobantes = {}): ResumenComprobante[] {
  const condiciones: string[] = [];
  const p: Record<string, unknown> = {};
  if (filtros.numero) {
    condiciones.push(`minusculas(k.serie || '-' || k.correlativo) LIKE @numero ESCAPE '\\'`);
    p.numero = patronContiene(filtros.numero.toLocaleLowerCase('es'));
  }
  const fecha = `coalesce(k.fecha_emision, date(k.creado_en, 'localtime'))`;
  if (filtros.desde) {
    condiciones.push(`${fecha} >= @desde`);
    p.desde = filtros.desde;
  }
  if (filtros.hasta) {
    condiciones.push(`${fecha} <= @hasta`);
    p.hasta = filtros.hasta;
  }
  if (filtros.cliente) {
    condiciones.push(`minusculas(k.cliente_nombre) LIKE @cliente ESCAPE '\\'`);
    p.cliente = patronContiene(filtros.cliente.toLocaleLowerCase('es'));
  }
  if (filtros.documento) {
    condiciones.push(`k.cliente_numero_documento LIKE @documento ESCAPE '\\'`);
    p.documento = patronContiene(filtros.documento);
  }
  if (filtros.estado) {
    condiciones.push('k.estado = @estado');
    p.estado = filtros.estado;
  }
  if (filtros.anulacion === 'anulado') condiciones.push(`${ULTIMA_ANULACION} = 'aceptada'`);
  if (filtros.anulacion === 'en_curso') condiciones.push(`${ULTIMA_ANULACION} IN ('enviando', 'pendiente', 'sin_respuesta')`);
  if (filtros.anulacion === 'ninguna') condiciones.push(`coalesce(${ULTIMA_ANULACION}, 'rechazada') = 'rechazada'`);
  if (filtros.proveedor) {
    condiciones.push('k.proveedor = @proveedor');
    p.proveedor = filtros.proveedor;
  }
  if (filtros.usuarioId !== undefined) {
    condiciones.push('k.venta_id IN (SELECT id FROM ventas WHERE usuario_id = @usuarioId)');
    p.usuarioId = filtros.usuarioId;
  }
  const where = condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : '';
  return (
    obtenerDb()
      .prepare(`${SELECT_COMPROBANTE} ${where} ORDER BY ${fecha} DESC, k.id DESC LIMIT @limite`)
      .all({ ...p, limite: filtros.limite ?? 200 }) as FilaComprobante[]
  ).map(aResumen);
}

function exigirConfiguracion(): ConfiguracionApisunat {
  const estado = configuracionApisunat();
  if (!estado.configurada) {
    throw new ErrorComprobante(
      'NO_CONFIGURADA',
      `La emisión electrónica con APISUNAT no está configurada. Falta configurar en el servidor: ${estado.faltantes.join(', ')}. ` +
        'No se envió ningún comprobante.',
    );
  }
  return estado.config;
}

// ---------------------------------------------------------------------------
// Interpretación de las respuestas y registro
// ---------------------------------------------------------------------------

const ESTADO_INTERNO: Record<EstadoApisunat, 'aceptado' | 'pendiente' | 'rechazado'> = {
  ACEPTADO: 'aceptado',
  PENDIENTE: 'pendiente',
  RECHAZADO: 'rechazado',
};

function esEstadoApisunat(estado: string | null): estado is EstadoApisunat {
  return estado !== null && (ESTADOS_APISUNAT as readonly string[]).includes(estado);
}

type Operacion = 'emision' | 'consulta';

/**
 * Guarda en el historial la llamada a APISUNAT y, si corresponde, actualiza el
 * comprobante. `nuevoEstado` null deja el estado como está (solo se libera la
 * marca de «en curso»).
 */
function registrar(
  id: number,
  operacion: Operacion,
  resultado: ResultadoLlamada,
  conclusion: EnvioComprobante['resultado'],
  nuevoEstado: EstadoComprobante | null,
  motivo: string | null,
  usuarioId: number,
): void {
  const db = obtenerDb();
  db.transaction(() => {
    const respuesta = resultado.tipo === 'respuesta' ? resultado : null;
    const mensaje = respuesta ? respuesta.mensaje : resultado.tipo === 'sin_respuesta' ? resultado.motivo : null;
    db.prepare(
      `INSERT INTO comprobante_envios
         (comprobante_id, operacion, http_estado, resultado, estado_proveedor, mensaje, respuesta_json, duracion_ms, usuario_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      operacion,
      respuesta?.http ?? null,
      conclusion,
      respuesta?.estado ?? null,
      mensaje,
      respuesta?.cuerpoGuardable ?? null,
      resultado.duracionMs,
      usuarioId,
    );

    // HU0020: cada emisión, reenvío y consulta queda en la auditoría.
    const datos = db
      .prepare('SELECT serie, correlativo, venta_id, estado FROM comprobantes WHERE id = ?')
      .get(id) as { serie: string; correlativo: number; venta_id: number; estado: EstadoComprobante };
    const numero = numeroComprobante(datos.serie, datos.correlativo);
    const estadoFinal = nuevoEstado ?? datos.estado;
    registrarAuditoria(db, {
      usuarioId,
      accion: operacion === 'emision' ? 'comprobante.emitir' : 'comprobante.consultar',
      entidad: 'comprobante',
      entidadId: id,
      descripcion:
        `${operacion === 'emision' ? 'Envío a APISUNAT (pruebas)' : 'Consulta en APISUNAT (pruebas)'} de ${numero} · ` +
        `venta N.° ${datos.venta_id} · resultado: ${conclusion}` +
        (respuesta?.estado ? ` (APISUNAT: ${respuesta.estado})` : '') +
        ` · estado guardado: ${estadoFinal}` +
        (mensaje ? ` · ${mensaje}` : ''),
      detalle: {
        ventaId: datos.venta_id,
        numero,
        http: respuesta?.http ?? null,
        resultado: conclusion,
        estadoProveedor: respuesta?.estado ?? null,
        estadoGuardado: estadoFinal,
      },
    });

    if (nuevoEstado === null) {
      db.prepare(
        `UPDATE comprobantes SET enviando_desde = NULL, actualizado_en = datetime('now'),
                consultado_en = CASE WHEN ? = 'consulta' THEN datetime('now') ELSE consultado_en END
          WHERE id = ?`,
      ).run(operacion, id);
      return;
    }

    const conRecursos = respuesta !== null && respuesta.exito && esEstadoApisunat(respuesta.estado);
    const recursos = conRecursos ? respuesta.recursos : null;
    const final = nuevoEstado === 'aceptado' || nuevoEstado === 'rechazado';
    db.prepare(
      `UPDATE comprobantes
          SET estado = @estado,
              motivo_estado = @motivo,
              respondido_en = CASE WHEN @final = 1 THEN datetime('now') ELSE NULL END,
              enviando_desde = NULL,
              estado_proveedor = CASE WHEN @conRecursos = 1 THEN @estadoProveedor ELSE estado_proveedor END,
              mensaje_proveedor = CASE WHEN @mensaje IS NOT NULL THEN @mensaje ELSE mensaje_proveedor END,
              hash = coalesce(@hash, hash),
              xml_url = coalesce(@xml, xml_url),
              cdr_url = coalesce(@cdr, cdr_url),
              pdf_json = coalesce(@pdf, pdf_json),
              consultado_en = CASE WHEN @operacion = 'consulta' THEN datetime('now') ELSE consultado_en END,
              actualizado_en = datetime('now')
        WHERE id = @id`,
    ).run({
      id,
      estado: nuevoEstado,
      motivo,
      final: final ? 1 : 0,
      conRecursos: conRecursos ? 1 : 0,
      estadoProveedor: respuesta?.estado ?? null,
      mensaje: respuesta?.mensaje ?? null,
      hash: recursos?.hash ?? null,
      xml: recursos?.xml ?? null,
      cdr: recursos?.cdr ?? null,
      pdf: recursos && Object.keys(recursos.pdf).length > 0 ? JSON.stringify(recursos.pdf) : null,
      operacion,
    });
  }).immediate();
}

/**
 * Aplica el resultado de una EMISIÓN (POST /api/v3/documents):
 * - success = true y estado documentado → ese estado.
 * - success = true sin estado reconocido → `pendiente` (APISUNAT lo recibió) y se consulta después.
 * - success = false con HTTP 4xx → `error`: APISUNAT no procesó la solicitud. Se muestra su mensaje.
 * - Sin respuesta, HTTP 5xx o respuesta ilegible → `sin_respuesta`: no se sabe si lo registró.
 */
function aplicarEmision(id: number, resultado: ResultadoLlamada, usuarioId: number): void {
  if (resultado.tipo === 'sin_respuesta') {
    registrar(id, 'emision', resultado, 'sin_respuesta', 'sin_respuesta', resultado.motivo, usuarioId);
    return;
  }
  if (resultado.exito) {
    if (esEstadoApisunat(resultado.estado)) {
      const estado = ESTADO_INTERNO[resultado.estado];
      const motivo =
        estado === 'rechazado'
          ? (resultado.mensaje ?? 'APISUNAT devolvió el estado RECHAZADO sin mensaje. Revisa el CDR.')
          : null;
      registrar(id, 'emision', resultado, estado, estado, motivo, usuarioId);
    } else {
      const motivo = `APISUNAT recibió la solicitud pero no devolvió un estado reconocido${resultado.estado ? ` («${resultado.estado}»)` : ''}. Consulta el estado.`;
      registrar(id, 'emision', resultado, 'pendiente', 'pendiente', motivo, usuarioId);
    }
    return;
  }
  if (resultado.http >= 400 && resultado.http < 500) {
    const motivo = resultado.mensaje ?? `APISUNAT rechazó la solicitud (HTTP ${resultado.http}) sin mensaje.`;
    registrar(id, 'emision', resultado, 'error', 'error', motivo, usuarioId);
    return;
  }
  const motivo = `Respuesta no válida de APISUNAT (HTTP ${resultado.http}): no se sabe si registró el comprobante. Consulta antes de reenviar.`;
  registrar(id, 'emision', resultado, 'sin_respuesta', 'sin_respuesta', motivo, usuarioId);
}

// ---------------------------------------------------------------------------
// HU006 / HU007: emitir
// ---------------------------------------------------------------------------

const MAX_CONSULTAS_CORRELATIVO = 24;
const MAX_CORRELATIVO_BUSQUEDA = 99_999_999;
const MAX_REINTENTOS_DUPLICADO = 2;

type EstadoCorrelativoRemoto = 'libre' | 'ocupado' | 'error';

async function consultarDisponibilidadCorrelativo(
  config: ConfiguracionApisunat,
  documento: TipoComprobante,
  serie: string,
  numero: number,
): Promise<EstadoCorrelativoRemoto> {
  const respuesta = await consultarEnApisunat(config, { documento, serie, numero });
  if (respuesta.tipo !== 'respuesta') return 'error';
  if (respuesta.exito) return 'ocupado';
  if (respuesta.http === 400) return 'libre';
  return 'error';
}

/**
 * Consulta /api/v3/status con búsqueda exponencial y binaria para encontrar el
 * primer correlativo no registrado en APISUNAT a partir de `desde`. Devuelve
 * `null` si no se pudo verificar por red, token o error del servidor.
 */
export async function buscarSiguienteLibreEnApisunat(
  config: ConfiguracionApisunat,
  documento: TipoComprobante,
  serie: string,
  desde: number,
): Promise<number | null> {
  let consultas = 0;
  const consultar = async (numero: number): Promise<EstadoCorrelativoRemoto> => {
    if (consultas >= MAX_CONSULTAS_CORRELATIVO || numero <= 0 || numero > MAX_CORRELATIVO_BUSQUEDA) {
      return 'error';
    }
    consultas++;
    return consultarDisponibilidadCorrelativo(config, documento, serie, numero);
  };

  const primero = await consultar(desde);
  if (primero === 'libre') return desde;
  if (primero === 'error') return null;

  let ocupado = desde;
  let paso = 1;
  let libre: number | null = null;

  while (consultas < MAX_CONSULTAS_CORRELATIVO && desde + paso <= MAX_CORRELATIVO_BUSQUEDA) {
    const candidato = desde + paso;
    const estado = await consultar(candidato);
    if (estado === 'error') return null;
    if (estado === 'libre') {
      libre = candidato;
      break;
    }
    ocupado = candidato;
    paso *= 2;
  }

  if (libre === null) return null;

  while (libre - ocupado > 1 && consultas < MAX_CONSULTAS_CORRELATIVO) {
    const medio = Math.floor((ocupado + libre) / 2);
    const estado = await consultar(medio);
    if (estado === 'error') return null;
    if (estado === 'libre') libre = medio;
    else ocupado = medio;
  }

  return libre;
}

function esErrorCorrelativoDuplicado(resultado: ResultadoLlamada): boolean {
  if (resultado.tipo !== 'respuesta' || resultado.exito || resultado.http !== 400) return false;
  return /emitid[oa]\s+anteriormente|ya\s+fue\s+emitid[oa]|ya\s+existe|duplicad/i.test(resultado.mensaje ?? '');
}

interface VentaElegible {
  id: number;
  cliente_tipo_documento: TipoDocumento;
  cliente_numero_documento: string;
  cliente_nombre: string;
  valor_venta_centimos: number;
  igv_centimos: number;
  total_centimos: number;
  direccion: string | null;
  lineas: LineaVenta[];
}

function leerVentaElegible(
  db: ReturnType<typeof obtenerDb>,
  ventaId: number,
  tipo: TipoComprobante,
): VentaElegible {
  const venta = db
    .prepare(
      `SELECT v.id, v.cliente_tipo_documento, v.cliente_numero_documento, v.cliente_nombre,
              v.valor_venta_centimos, v.igv_centimos, v.total_centimos, c.direccion
         FROM ventas v JOIN clientes c ON c.id = v.cliente_id
        WHERE v.id = ?`,
    )
    .get(ventaId) as Omit<VentaElegible, 'lineas'> | undefined;
  if (!venta) throw new ErrorNoEncontrado('venta');

  const vigente = db
    .prepare(
      `SELECT id, serie, correlativo FROM comprobantes
        WHERE venta_id = ? AND proveedor = 'apisunat' AND estado IN (${ESTADOS_VIGENTES.map(() => '?').join(', ')})`,
    )
    .get(ventaId, ...ESTADOS_VIGENTES) as { id: number; serie: string; correlativo: number } | undefined;
  if (vigente) {
    throw new ErrorComprobante(
      'YA_EXISTE',
      `La venta N.° ${ventaId} ya tiene el comprobante ${numeroComprobante(vigente.serie, vigente.correlativo)}. No se emitió otro.`,
      vigente.id,
    );
  }

  if (tipo === 'factura') {
    const problema = problemaParaFactura(venta.cliente_tipo_documento, venta.cliente_numero_documento);
    if (problema) throw new ErrorComprobante('FACTURA_SIN_RUC', `No se envió la factura. ${problema}`);
  }
  if (!venta.cliente_nombre.trim()) {
    throw new ErrorComprobante(
      'DATOS_INVALIDOS',
      'La venta no tiene el nombre o la razón social del cliente. No se envió el comprobante.',
    );
  }

  const lineas = lineasDeVenta(ventaId);
  if (lineas.length === 0) {
    throw new ErrorComprobante('DATOS_INVALIDOS', 'La venta no tiene productos. No se envió el comprobante.');
  }

  return { ...venta, lineas };
}

/**
 * Emite la boleta o factura de una venta en APISUNAT (ambiente de pruebas).
 *
 * 1. Comprueba la configuración (sin ella no se guarda ni se envía nada).
 * 2. Verifica elegibilidad y busca el primer correlativo libre en APISUNAT
 *    (útil si la organización ya emitió comprobantes previos en la misma serie).
 * 3. Transacción: revalida la venta, reserva el correlativo y guarda el intento
 *    en estado `enviando` con el cuerpo exacto a enviar.
 * 4. Envía la solicitud y guarda el resultado (ver `aplicarEmision`). Si aun así
 *    APISUNAT indica que ese número ya fue emitido, avanza al siguiente libre.
 */
export async function emitirComprobante(ventaId: number, tipo: TipoComprobante, usuarioId: number): Promise<Comprobante> {
  const config = exigirConfiguracion();
  const db = obtenerDb();
  const serie = config.series[tipo];

  const siguienteLocal = (): number => {
    const { siguiente } = db
      .prepare('SELECT coalesce(max(correlativo), 0) + 1 AS siguiente FROM comprobantes WHERE serie = ?')
      .get(serie) as { siguiente: number };
    return siguiente;
  };

  const reservarConMinimo = (correlativoMinimo: number): { id: number; correlativo: number; solicitud: Record<string, unknown> } => {
    const reservar = db.transaction((): { id: number; correlativo: number; solicitud: Record<string, unknown> } => {
      const venta = leerVentaElegible(db, ventaId, tipo);

      // Siguiente número de la serie. Nunca se reutiliza un número ya intentado,
      // aunque APISUNAT lo haya rechazado o no lo haya procesado.
      const correlativo = Math.max(siguienteLocal(), correlativoMinimo);
      const anterior = db
        .prepare(
          `SELECT id FROM comprobantes WHERE venta_id = ? AND proveedor = 'apisunat' AND estado IN ('rechazado', 'error')
            ORDER BY id DESC`,
        )
        .get(ventaId) as { id: number } | undefined;

      const { fecha, hora } = fechaHoraLima();
      let solicitud: Record<string, unknown>;
      try {
        solicitud = construirSolicitud({
          tipo,
          serie,
          correlativo,
          fechaEmision: fecha,
          horaEmision: hora,
          cliente: {
            tipoDocumento: venta.cliente_tipo_documento,
            numeroDocumento: venta.cliente_numero_documento,
            nombre: venta.cliente_nombre,
            direccion: venta.direccion,
          },
          lineas: venta.lineas,
          totalCentimos: venta.total_centimos,
        });
      } catch (error) {
        if (error instanceof ErrorSolicitud) throw new ErrorComprobante('DATOS_INVALIDOS', error.message);
        throw error;
      }

      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO comprobantes
             (venta_id, tipo, proveedor, ambiente, serie, correlativo, estado, enviando_desde,
              emisor_ruc, emisor_razon_social, emisor_direccion,
              cliente_tipo_documento, cliente_numero_documento, cliente_nombre, cliente_direccion,
              valor_venta_centimos, igv_centimos, total_centimos, simulado, usuario_id, reemplaza_id,
              fecha_emision, hora_emision, solicitud_json, intentos_envio)
           VALUES (?, ?, 'apisunat', 'pruebas', ?, ?, 'enviando', datetime('now'), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 1)`,
        )
        .run(
          ventaId,
          tipo,
          serie,
          correlativo,
          config.emisor.ruc,
          config.emisor.razonSocial,
          config.emisor.direccion,
          venta.cliente_tipo_documento,
          venta.cliente_numero_documento,
          venta.cliente_nombre,
          venta.direccion,
          venta.valor_venta_centimos,
          venta.igv_centimos,
          venta.total_centimos,
          usuarioId,
          anterior?.id ?? null,
          fecha,
          hora,
          JSON.stringify(solicitud),
        );
      return { id: Number(lastInsertRowid), correlativo, solicitud };
    });

    try {
      // `immediate`: dos peticiones simultáneas no pueden tomar el mismo número
      // ni emitir dos comprobantes para la misma venta.
      return reservar.immediate();
    } catch (error) {
      if (esConflictoUnico(error)) {
        throw new ErrorComprobante('YA_EXISTE', `La venta N.° ${ventaId} ya tiene un comprobante en curso o emitido. No se emitió otro.`);
      }
      throw error;
    }
  };

  leerVentaElegible(db, ventaId, tipo);
  let minimo = siguienteLocal();
  const libreInicial = await buscarSiguienteLibreEnApisunat(config, tipo, serie, minimo);
  if (libreInicial !== null) minimo = Math.max(minimo, libreInicial);

  let ultimoId = 0;
  for (let intento = 0; intento <= MAX_REINTENTOS_DUPLICADO; intento++) {
    const reserva = reservarConMinimo(minimo);
    ultimoId = reserva.id;
    const resultado = await enviarComprobante(config, reserva.solicitud);
    aplicarEmision(reserva.id, resultado, usuarioId);

    if (!esErrorCorrelativoDuplicado(resultado) || intento === MAX_REINTENTOS_DUPLICADO) {
      break;
    }
    const siguienteLibre = await buscarSiguienteLibreEnApisunat(config, tipo, serie, reserva.correlativo + 1);
    minimo = siguienteLibre !== null ? Math.max(reserva.correlativo + 1, siguienteLibre) : reserva.correlativo + 1;
  }

  return obtenerComprobante(ultimoId)!;
}

// ---------------------------------------------------------------------------
// HU008: consultar estado y reintentar de forma segura
// ---------------------------------------------------------------------------

export type AccionConsulta = 'consultado' | 'reenviado' | 'sin_cambios';

/**
 * Consulta en APISUNAT el estado de un comprobante (POST /api/v3/status) y lo
 * actualiza. Se puede usar con `pendiente`, `sin_respuesta` o un envío que quedó
 * «en curso» por más de 2 minutos.
 *
 * Si el comprobante está `sin_respuesta` (o quedó en curso) y APISUNAT responde
 * que no lo tiene registrado, recién entonces se REENVÍA la misma solicitud
 * guardada (mismo número). Si APISUNAT indica que ese número ya fue emitido, se
 * vuelve a consultar para adoptar su estado real. Así no se duplica.
 */
export async function consultarComprobante(
  id: number,
  usuarioId: number,
): Promise<{ comprobante: Comprobante; accion: AccionConsulta }> {
  const config = exigirConfiguracion();
  const db = obtenerDb();

  const fila = db
    .transaction(() => {
      const f = db
        .prepare(
          `SELECT proveedor, tipo, serie, correlativo, estado, solicitud_json,
                  (enviando_desde IS NOT NULL AND enviando_desde > datetime('now', '-${EN_CURSO_SEGUNDOS} seconds')) AS en_curso
             FROM comprobantes WHERE id = ?`,
        )
        .get(id) as
        | {
            proveedor: ProveedorComprobante;
            tipo: TipoComprobante;
            serie: string;
            correlativo: number;
            estado: EstadoComprobante;
            solicitud_json: string | null;
            en_curso: number;
          }
        | undefined;
      if (!f) throw new ErrorNoEncontrado('comprobante');
      const numero = numeroComprobante(f.serie, f.correlativo);
      if (f.proveedor !== 'apisunat') {
        throw new ErrorComprobante('NO_CONSULTABLE', `${numero} es un registro del simulador anterior: no existe en APISUNAT.`, id);
      }
      if (f.en_curso === 1) {
        throw new ErrorComprobante('EN_CURSO', `Ya hay una solicitud en curso para ${numero}. Espera un momento y vuelve a consultar.`, id);
      }
      if (!['pendiente', 'sin_respuesta', 'enviando'].includes(f.estado)) {
        throw new ErrorComprobante(
          'NO_CONSULTABLE',
          `${numero} ya tiene un resultado definitivo de APISUNAT; no es necesario volver a consultarlo.`,
          id,
        );
      }
      // Un envío que quedó «enviando» (servidor caído a mitad) se trata como sin respuesta.
      db.prepare(
        `UPDATE comprobantes
            SET enviando_desde = datetime('now'),
                estado = CASE WHEN estado = 'enviando' THEN 'sin_respuesta' ELSE estado END,
                motivo_estado = CASE WHEN estado = 'enviando'
                                     THEN 'El envío anterior se interrumpió sin respuesta.' ELSE motivo_estado END
          WHERE id = ?`,
      ).run(id);
      return { ...f, estado: f.estado === 'enviando' ? ('sin_respuesta' as const) : f.estado };
    })
    .immediate();

  const consulta = { documento: fila.tipo, serie: fila.serie, numero: fila.correlativo };
  const respuesta = await consultarEnApisunat(config, consulta);

  // 1. APISUNAT tiene el comprobante: se adopta su estado.
  if (respuesta.tipo === 'respuesta' && respuesta.exito && esEstadoApisunat(respuesta.estado)) {
    const estado = ESTADO_INTERNO[respuesta.estado];
    const motivo =
      estado === 'rechazado' ? (respuesta.mensaje ?? 'APISUNAT devolvió el estado RECHAZADO sin mensaje. Revisa el CDR.') : null;
    registrar(id, 'consulta', respuesta, estado, estado, motivo, usuarioId);
    return { comprobante: obtenerComprobante(id)!, accion: 'consultado' };
  }

  // 2. APISUNAT respondió que no lo tiene registrado (HTTP 400, success = false,
  //    según la documentación de /status).
  const noRegistrado = respuesta.tipo === 'respuesta' && !respuesta.exito && respuesta.http === 400;
  if (noRegistrado && fila.estado === 'sin_respuesta' && fila.solicitud_json) {
    registrar(id, 'consulta', respuesta, 'no_registrado', null, null, usuarioId);
    // Reenvío seguro: misma solicitud, mismo número.
    db.prepare(
      `UPDATE comprobantes SET estado = 'enviando', enviando_desde = datetime('now'), intentos_envio = intentos_envio + 1,
              actualizado_en = datetime('now')
        WHERE id = ? AND estado = 'sin_respuesta'`,
    ).run(id);
    const envio = await enviarComprobante(config, JSON.parse(fila.solicitud_json) as object);
    const duplicado = envio.tipo === 'respuesta' && !envio.exito && envio.http === 400;
    if (!duplicado) {
      aplicarEmision(id, envio, usuarioId);
      return { comprobante: obtenerComprobante(id)!, accion: 'reenviado' };
    }
    // APISUNAT rechazó el reenvío (p. ej. «fue emitido anteriormente»): se
    // consulta una vez más para no perder un comprobante que sí existe.
    const rechazoReenvio = envio.mensaje ?? 'APISUNAT rechazó el reenvío (HTTP 400).';
    registrar(id, 'emision', envio, 'error', 'sin_respuesta', rechazoReenvio, usuarioId);
    const otra = await consultarEnApisunat(config, consulta);
    if (otra.tipo === 'respuesta' && otra.exito && esEstadoApisunat(otra.estado)) {
      const estado = ESTADO_INTERNO[otra.estado];
      const motivo =
        estado === 'rechazado' ? (otra.mensaje ?? 'APISUNAT devolvió el estado RECHAZADO sin mensaje. Revisa el CDR.') : null;
      registrar(id, 'consulta', otra, estado, estado, motivo, usuarioId);
    } else if (otra.tipo === 'respuesta' && !otra.exito && otra.http === 400) {
      // Ni lo tiene registrado ni acepta el reenvío: la solicitud no se procesó.
      registrar(id, 'consulta', otra, 'no_registrado', 'error', rechazoReenvio, usuarioId);
    } else {
      // No se pudo confirmar: sigue «sin respuesta» para consultarlo más tarde.
      registrar(
        id,
        'consulta',
        otra,
        otra.tipo === 'sin_respuesta' ? 'sin_respuesta' : 'error',
        'sin_respuesta',
        `APISUNAT rechazó el reenvío («${rechazoReenvio}») y no se pudo confirmar el estado. Vuelve a consultar.`,
        usuarioId,
      );
    }
    return { comprobante: obtenerComprobante(id)!, accion: 'reenviado' };
  }

  // 3. Cualquier otro caso (sin conexión, token no válido, error del servidor):
  //    el estado no cambia y se guarda la consulta en el historial.
  const conclusion: EnvioComprobante['resultado'] =
    respuesta.tipo === 'sin_respuesta' ? 'sin_respuesta' : noRegistrado ? 'no_registrado' : 'error';
  registrar(id, 'consulta', respuesta, conclusion, null, null, usuarioId);
  return { comprobante: obtenerComprobante(id)!, accion: 'sin_cambios' };
}
