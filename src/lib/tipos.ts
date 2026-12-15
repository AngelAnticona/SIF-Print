// Tipos compartidos entre el servidor y los componentes React.
// Este archivo solo contiene tipos: no importa nada del servidor.

export interface UsuarioSesion {
  id: number;
  nombre: string;
  correo: string;
  rolClave: string;
  rolNombre: string;
  rutaInicio: string;
  permisos: string[];
}

export interface Rol {
  id: number;
  clave: string;
  nombre: string;
}

export interface Usuario {
  id: number;
  nombre: string;
  correo: string;
  rolId: number;
  rolNombre: string;
  activo: boolean;
  creadoEn: string;
}

export interface Producto {
  id: number;
  sku: string;
  nombre: string;
  descripcion: string | null;
  /** Precio de venta final, con IGV incluido. */
  precioCentimos: number;
  /** Marca «disponible para la venta» que define el administrador. */
  disponible: boolean;
  /** Unidades en inventario. Nunca es negativo. */
  stock: number;
}

export interface MetodoPago {
  clave: string;
  nombre: string;
}

export interface LineaVenta {
  productoId: number;
  sku: string;
  nombre: string;
  cantidad: number;
  precioUnitarioCentimos: number;
  importeCentimos: number;
}

export interface HistorialDetallesAdicionales {
  id: number;
  ventaId: number;
  valorAnterior: string | null;
  valorNuevo: string | null;
  usuarioNombre: string;
  /** Fecha y hora local del servidor, «AAAA-MM-DD HH:MM:SS». */
  creadoEn: string;
}

export interface Venta {
  id: number;
  clienteId: number;
  /** Copia de la identidad del cliente tal como estaba al registrar la venta. */
  clienteNombre: string;
  clienteDocumento: string;
  clienteTipoDocumento: TipoDocumento;
  clienteNumeroDocumento: string;
  vendedorNombre: string;
  metodoPago: string;
  metodoPagoNombre: string;
  valorVentaCentimos: number;
  igvCentimos: number;
  totalCentimos: number;
  detallesAdicionales: string | null;
  /** Fecha y hora local del servidor, «AAAA-MM-DD HH:MM:SS». */
  creadaEn: string;
  lineas: LineaVenta[];
}

export type TipoMovimiento = 'ingreso' | 'venta' | 'reversion' | 'ajuste';

export interface MovimientoStock {
  id: number;
  productoId: number;
  sku: string;
  productoNombre: string;
  /**
   * `reversion`: resta las unidades de un ingreso manual revertido.
   * `ajuste`: corrige la cantidad de un ingreso; suma o resta la diferencia.
   */
  tipo: TipoMovimiento;
  cantidad: number;
  stockAnterior: number;
  stockResultante: number;
  motivo: string;
  usuarioNombre: string;
  ventaId: number | null;
  /** En una reversión: id del ingreso que revierte. */
  movimientoRevertidoId: number | null;
  /** En un ingreso ya revertido: id del movimiento de reversión. */
  revertidoPorId: number | null;
  /** En un ajuste: id del ingreso corregido. */
  movimientoCorregidoId: number | null;
  /** En un ajuste: cantidad que registraba el ingreso antes de esta corrección. */
  cantidadAnterior: number | null;
  /** En un ajuste: cantidad corregida del ingreso. */
  cantidadCorregida: number | null;
  /** En un ingreso: cantidad vigente (la de la última corrección, o la original). */
  cantidadVigente: number | null;
  /** En un ingreso: cuántas veces se corrigió. */
  correcciones: number;
  /** Stock actual del producto (no el de la fecha del movimiento). */
  stockActualProducto: number;
  /** Fecha y hora local del servidor, «AAAA-MM-DD HH:MM:SS». */
  creadoEn: string;
}

export type TipoDocumento = 'DNI' | 'RUC';

export interface Cliente {
  id: number;
  tipoDocumento: TipoDocumento;
  numeroDocumento: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
  creadoEn: string;
}

// ---------- Sprint 3: comprobantes electrónicos (HU006, HU007, HU008) ----------

export type TipoComprobante = 'boleta' | 'factura';

/**
 * enviando: solicitud a APISUNAT en curso; pendiente / aceptado / rechazado:
 * estado devuelto por APISUNAT; error: APISUNAT no procesó la solicitud
 * (success = false); sin_respuesta: se perdió la comunicación y no se sabe si
 * APISUNAT recibió el comprobante (se consulta antes de reenviar).
 */
export type EstadoComprobante = 'pendiente' | 'enviando' | 'aceptado' | 'rechazado' | 'error' | 'sin_respuesta';

/** apisunat: emitido con APISUNAT (ambiente de pruebas). simulador-local: registro anterior del simulador. */
export type ProveedorComprobante = 'apisunat' | 'simulador-local';

/** Cada llamada a APISUNAT (emisión o consulta) y lo que respondió. */
export interface EnvioComprobante {
  id: number;
  operacion: 'emision' | 'consulta';
  httpEstado: number | null;
  resultado: 'pendiente' | 'aceptado' | 'rechazado' | 'error' | 'sin_respuesta' | 'no_registrado';
  estadoProveedor: string | null;
  mensaje: string | null;
  /** Respuesta recibida, sin credenciales. Solo se envía a quien puede revisar la validación. */
  respuestaJson: string | null;
  duracionMs: number | null;
  usuarioNombre: string;
  creadoEn: string;
}

/** Historial del simulador anterior (solo lectura). */
export interface ValidacionComprobante {
  id: number;
  resultado: 'aceptado' | 'rechazado' | 'error';
  motivo: string | null;
  escenario: string;
  proveedor: string;
  simulado: boolean;
  usuarioNombre: string;
  creadoEn: string;
}

export interface ResumenComprobante {
  id: number;
  ventaId: number;
  tipo: TipoComprobante;
  /** Serie y número, p. ej. «B001-12». */
  numero: string;
  estado: EstadoComprobante;
  motivoEstado: string | null;
  respondidoEn: string | null;
  clienteNombre: string;
  clienteDocumento: string;
  totalCentimos: number;
  proveedor: ProveedorComprobante;
  /** «pruebas» en los comprobantes de APISUNAT; null en los del simulador. */
  ambiente: 'pruebas' | null;
  simulado: boolean;
  creadoEn: string;
  /** Fecha de emisión enviada a APISUNAT (AAAA-MM-DD, Lima); null en el simulador. */
  fechaEmision: string | null;
  /** Estado de la última solicitud de anulación, o null si nunca se pidió (HU0015). */
  anulacionEstado: EstadoAnulacion | null;
}

// ---------- Sprint 4: anulación (HU0015) y auditoría (HU0020) ----------

/**
 * Estado de una solicitud de anulación ante APISUNAT (ambiente de pruebas):
 * enviando: solicitud en curso; pendiente: APISUNAT devolvió PENDIENTE;
 * aceptada: APISUNAT devolvió ACEPTADO; rechazada: APISUNAT no la procesó o
 * devolvió RECHAZADO (el comprobante NO queda anulado); sin_respuesta: se cortó
 * la comunicación y no se sabe si APISUNAT la recibió (verificar antes de reintentar).
 */
export type EstadoAnulacion = 'enviando' | 'pendiente' | 'aceptada' | 'rechazada' | 'sin_respuesta';

/** comunicacion_baja: factura (POST /api/v3/voided). resumen_diario: boleta (POST /api/v3/daily-summary). */
export type MecanismoAnulacion = 'comunicacion_baja' | 'resumen_diario';

export interface LlamadaAnulacion {
  id: number;
  operacion: 'envio' | 'verificacion';
  httpEstado: number | null;
  resultado: 'pendiente' | 'aceptada' | 'rechazada' | 'sin_respuesta' | 'consultado' | 'error';
  estadoProveedor: string | null;
  mensaje: string | null;
  /** Respuesta recibida, sin credenciales. */
  respuestaJson: string | null;
  duracionMs: number | null;
  usuarioNombre: string;
  creadoEn: string;
}

export interface Anulacion {
  id: number;
  mecanismo: MecanismoAnulacion;
  motivo: string;
  estado: EstadoAnulacion;
  estadoProveedor: string | null;
  mensajeProveedor: string | null;
  hash: string | null;
  xmlUrl: string | null;
  cdrUrl: string | null;
  intentosEnvio: number;
  enCurso: boolean;
  /** Se puede reintentar: está sin respuesta y ya se verificó después del último envío. */
  reintentable: boolean;
  usuarioNombre: string;
  creadoEn: string;
  respondidoEn: string | null;
  solicitudJson: string;
  llamadas: LlamadaAnulacion[];
}

export interface EventoAuditoria {
  id: number;
  usuarioId: number | null;
  usuarioNombre: string;
  accion: string;
  entidad: string;
  entidadId: number | null;
  descripcion: string;
  /** historial: reconstruido de los registros existentes al crear la auditoría. */
  origen: 'sistema' | 'historial';
  creadoEn: string;
}

export interface Comprobante extends ResumenComprobante {
  serie: string;
  correlativo: number;
  emisorRuc: string;
  emisorRazonSocial: string;
  emisorDireccion: string;
  clienteTipoDocumento: TipoDocumento;
  clienteNumeroDocumento: string;
  clienteDireccion: string | null;
  moneda: string;
  valorVentaCentimos: number;
  igvCentimos: number;
  usuarioNombre: string;
  metodoPagoNombre: string;
  ventaCreadaEn: string;
  reemplazaId: number | null;
  /** Si fue rechazado y luego reemplazado: id del comprobante nuevo. */
  reemplazadoPorId: number | null;
  lineas: LineaVenta[];
  /** Hora de emisión enviada a APISUNAT (hora de Lima). */
  horaEmision: string | null;
  /** Estado tal como lo escribió APISUNAT (p. ej. «ACEPTADO»). */
  estadoProveedor: string | null;
  mensajeProveedor: string | null;
  hash: string | null;
  xmlUrl: string | null;
  cdrUrl: string | null;
  /** Enlaces PDF devueltos por APISUNAT, por formato. */
  pdf: Record<string, string>;
  intentosEnvio: number;
  consultadoEn: string | null;
  /** true si hay una solicitud o consulta en curso. */
  enCurso: boolean;
  /** Cuerpo JSON enviado a APISUNAT (sin credenciales). */
  solicitudJson: string | null;
  envios: EnvioComprobante[];
  /** Historial del simulador anterior, si lo hay. */
  validaciones: ValidacionComprobante[];
  /** Solicitudes de anulación, de la más reciente a la más antigua. */
  anulaciones: Anulacion[];
}

/** Errores de validación por campo: { nombreDelCampo: mensaje }. */
export type ErroresCampos = Record<string, string>;
