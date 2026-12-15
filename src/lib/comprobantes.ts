// Textos de los comprobantes electrónicos, compartidos por las páginas Astro y
// los componentes React. Este archivo no importa nada del servidor.
import type {
  EstadoAnulacion,
  EstadoComprobante,
  MecanismoAnulacion,
  ProveedorComprobante,
  TipoComprobante,
} from './tipos.ts';

export const NOMBRE_TIPO: Record<TipoComprobante, string> = {
  boleta: 'Boleta electrónica',
  factura: 'Factura electrónica',
};

/**
 * Etiqueta del estado. Los comprobantes se emiten en el ambiente de PRUEBAS de
 * APISUNAT, que no comunica nada a SUNAT: por eso «Aceptado» indica «en
 * pruebas» y nunca se presenta como aceptación de SUNAT.
 */
const ETIQUETA_APISUNAT: Record<EstadoComprobante, string> = {
  enviando: 'Enviando…',
  pendiente: 'Pendiente',
  aceptado: 'Aceptado en pruebas',
  rechazado: 'Rechazado',
  error: 'Solicitud no procesada',
  sin_respuesta: 'Sin respuesta · por confirmar',
};

const ETIQUETA_SIMULADOR: Record<EstadoComprobante, string> = {
  enviando: 'Validando (simulador)',
  pendiente: 'Pendiente (simulador)',
  aceptado: 'Aceptado (simulador)',
  rechazado: 'Rechazado (simulador)',
  error: 'Error (simulador)',
  sin_respuesta: 'Sin respuesta (simulador)',
};

export function etiquetaEstado(estado: EstadoComprobante, proveedor: ProveedorComprobante = 'apisunat'): string {
  return (proveedor === 'apisunat' ? ETIQUETA_APISUNAT : ETIQUETA_SIMULADOR)[estado];
}

/** Estados para el filtro del listado. */
export const ETIQUETA_ESTADO = ETIQUETA_APISUNAT;

export const ESTILO_ESTADO: Record<EstadoComprobante, string> = {
  enviando: 'bg-tinta/10 text-tinta/75',
  pendiente: 'bg-tinta/10 text-tinta/75',
  aceptado: 'bg-cian/15 text-cian-oscuro',
  rechazado: 'bg-magenta/10 text-magenta-oscuro',
  error: 'bg-magenta/10 text-magenta-oscuro',
  sin_respuesta: 'bg-amarillo/25 text-amarillo-oscuro',
};

/** Explicación breve de cada estado, para el detalle del comprobante. */
export const AYUDA_ESTADO: Record<EstadoComprobante, string> = {
  enviando: 'La solicitud a APISUNAT está en curso.',
  pendiente: 'APISUNAT recibió el comprobante y aún no tiene la respuesta de validación. Consulta el estado en unos minutos.',
  aceptado: 'APISUNAT lo aceptó en su ambiente de pruebas. No se informa a SUNAT y no tiene validez tributaria.',
  rechazado: 'APISUNAT lo rechazó. El número queda usado; la venta se conserva y puedes emitir un comprobante nuevo.',
  error: 'APISUNAT no procesó la solicitud. La venta se conserva; corrige el dato indicado y emite de nuevo.',
  sin_respuesta:
    'No se obtuvo respuesta de APISUNAT. No se sabe si lo recibió: consulta el estado antes de volver a emitir.',
};

export const NOMBRE_AMBIENTE = 'APISUNAT · ambiente de pruebas (sandbox.apisunat.pe)';

// ---------- Sprint 4: anulación (HU0015) ----------

/** Etiqueta del estado de la anulación. «Anulado» siempre aclara que es en pruebas. */
export const ETIQUETA_ANULACION: Record<EstadoAnulacion, string> = {
  enviando: 'Anulación en curso',
  pendiente: 'Anulación pendiente',
  aceptada: 'Anulado en pruebas',
  rechazada: 'Anulación no aceptada',
  sin_respuesta: 'Anulación sin respuesta · por verificar',
};

export const ESTILO_ANULACION: Record<EstadoAnulacion, string> = {
  enviando: 'bg-tinta/10 text-tinta/75',
  pendiente: 'bg-amarillo/25 text-amarillo-oscuro',
  aceptada: 'bg-magenta/10 text-magenta-oscuro',
  rechazada: 'bg-tinta/10 text-tinta/75',
  sin_respuesta: 'bg-amarillo/25 text-amarillo-oscuro',
};

export const AYUDA_ANULACION: Record<EstadoAnulacion, string> = {
  enviando: 'La solicitud de anulación a APISUNAT está en curso.',
  pendiente:
    'APISUNAT recibió la anulación y respondió PENDIENTE. El comprobante todavía no figura como anulado. ' +
    'APISUNAT no documenta una consulta del estado de la anulación: revisa la plataforma de pruebas de APISUNAT.',
  aceptada:
    'APISUNAT aceptó la anulación en su ambiente de pruebas. No se informa a SUNAT y no tiene validez tributaria. ' +
    'La venta, el pago y el stock se conservan sin cambios.',
  rechazada: 'APISUNAT no aceptó la anulación. El comprobante NO quedó anulado; revisa el motivo indicado.',
  sin_respuesta:
    'No se obtuvo respuesta de APISUNAT. No se sabe si recibió la anulación y NO se marcó como anulado. ' +
    'Verifica el estado antes de reintentar para no duplicar la solicitud.',
};

export const NOMBRE_MECANISMO: Record<MecanismoAnulacion, string> = {
  comunicacion_baja: 'Comunicación de baja (factura)',
  resumen_diario: 'Resumen diario de anulación (boleta)',
};
