// Prepara el cuerpo JSON de una boleta o factura para APISUNAT (HU006, HU007).
//
// Solo usa los campos y valores de los ejemplos oficiales «Boleta simple (18%)»
// y «Factura simple» (venta interna al contado, gravada con IGV 18%):
// https://docs.apisunat.pe/facturacion/boleta-de-venta/boleta-simple-18
// https://docs.apisunat.pe/facturacion/factura-electronica/factura-simple
//
// Regla de precios de SIF-Print: el precio registrado YA INCLUYE el IGV. Por eso
// el valor unitario (sin IGV) que pide APISUNAT es precio / 1.18, con 6
// decimales como recomienda la documentación, y el `total` es exactamente el
// total de la venta: no se le vuelve a sumar IGV.

import { IGV_PORCENTAJE } from '../../calculos.ts';
import type { LineaVenta, TipoComprobante, TipoDocumento } from '../../tipos.ts';

/** Catálogo 06 de SUNAT (tipo de documento de identidad), como en los ejemplos: 1 = DNI, 6 = RUC. */
const CODIGO_DOCUMENTO: Record<TipoDocumento, string> = { DNI: '1', RUC: '6' };

export interface DatosSolicitud {
  tipo: TipoComprobante;
  serie: string;
  correlativo: number;
  fechaEmision: string;
  horaEmision: string;
  cliente: { tipoDocumento: TipoDocumento; numeroDocumento: string; nombre: string; direccion: string | null };
  lineas: Pick<LineaVenta, 'sku' | 'nombre' | 'cantidad' | 'precioUnitarioCentimos'>[];
  totalCentimos: number;
}

/** El cuerpo no se puede armar sin alterar el total (no se envía nada). */
export class ErrorSolicitud extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'ErrorSolicitud';
  }
}

/** Fecha (AAAA-MM-DD) y hora (HH:MM:SS) actuales en Lima, para la emisión. */
export function fechaHoraLima(fecha = new Date()): { fecha: string; hora: string } {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(fecha)
      .map((p) => [p.type, p.value]),
  );
  return { fecha: `${partes.year}-${partes.month}-${partes.day}`, hora: `${partes.hour}:${partes.minute}:${partes.second}` };
}

/** Valor unitario sin IGV, en soles con 6 decimales: precio con IGV / 1.18. */
export function valorUnitarioSinIgv(precioCentimos: number): string {
  return (precioCentimos / (100 + IGV_PORCENTAJE)).toFixed(6);
}

export function construirSolicitud(datos: DatosSolicitud): Record<string, unknown> {
  const items = datos.lineas.map((linea) => ({
    unidad_de_medida: 'NIU',
    // `codigo_interno` figura como opcional solo en el ejemplo de factura.
    ...(datos.tipo === 'factura' ? { codigo_interno: linea.sku } : {}),
    descripcion: linea.nombre,
    cantidad: String(linea.cantidad),
    valor_unitario: valorUnitarioSinIgv(linea.precioUnitarioCentimos),
    porcentaje_igv: String(IGV_PORCENTAJE),
    codigo_tipo_afectacion_igv: '10',
    nombre_tributo: 'IGV',
  }));

  // Comprobación: con el valor unitario redondeado a 6 decimales, el total con
  // IGV debe seguir siendo el de la venta. Si no, no se envía.
  const reconstruido = items.reduce(
    (suma, item) => suma + Number(item.valor_unitario) * Number(item.cantidad) * (1 + IGV_PORCENTAJE / 100),
    0,
  );
  if (Math.abs(reconstruido - datos.totalCentimos / 100) >= 0.005) {
    throw new ErrorSolicitud(
      'No se pudo expresar el valor unitario sin IGV con 6 decimales sin cambiar el total de la venta. No se envió el comprobante.',
    );
  }

  return {
    documento: datos.tipo,
    serie: datos.serie,
    numero: datos.correlativo,
    fecha_de_emision: datos.fechaEmision,
    hora_de_emision: datos.horaEmision,
    moneda: 'PEN',
    tipo_operacion: '0101',
    cliente_tipo_de_documento: CODIGO_DOCUMENTO[datos.cliente.tipoDocumento],
    cliente_numero_de_documento: datos.cliente.numeroDocumento,
    cliente_denominacion: datos.cliente.nombre,
    // Sin dirección registrada se usa «-», como en el ejemplo oficial «Boleta sin DNI».
    cliente_direccion: datos.cliente.direccion?.trim() || '-',
    items,
    total: (datos.totalCentimos / 100).toFixed(2),
  };
}
