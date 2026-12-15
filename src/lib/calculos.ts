// Cálculo de importes de una venta (HU005). Lo usan el carrito (para mostrar el
// resumen) y el servidor (que recalcula con los precios de la base de datos).
// Este archivo no importa nada del servidor.
//
// Regla de precios: el precio de cada producto YA INCLUYE el IGV y es lo que
// paga el cliente. El IGV no se suma: se desglosa del total.

/** Tasa del IGV en porcentaje. */
export const IGV_PORCENTAJE = 18;

export interface LineaCalculo {
  precioUnitarioCentimos: number;
  cantidad: number;
}

export interface ResumenVenta {
  /** Valor de venta sin IGV (total / 1.18). */
  valorVentaCentimos: number;
  /** IGV incluido en el total (total × 18 / 118). */
  igvCentimos: number;
  /** Suma de los importes de las líneas: es lo que paga el cliente. */
  totalCentimos: number;
}

/** Importe final de una línea: precio unitario con IGV × cantidad. */
export function importeLinea(linea: LineaCalculo): number {
  return linea.precioUnitarioCentimos * linea.cantidad;
}

/**
 * Desglosa el IGV incluido en un total. Se trabaja en céntimos enteros: el valor
 * de venta se redondea al céntimo más cercano (total × 100 / 118) y el IGV es la
 * diferencia, de modo que valor de venta + IGV = total siempre.
 * Ej.: S/ 118.00 → 100.00 + 18.00; S/ 100.00 → 84.75 + 15.25.
 */
export function desglosarIgv(totalCentimos: number): ResumenVenta {
  const valorVentaCentimos = Math.round((totalCentimos * 100) / (100 + IGV_PORCENTAJE));
  return { valorVentaCentimos, igvCentimos: totalCentimos - valorVentaCentimos, totalCentimos };
}

export function calcularResumen(lineas: LineaCalculo[]): ResumenVenta {
  return desglosarIgv(lineas.reduce((suma, linea) => suma + importeLinea(linea), 0));
}
