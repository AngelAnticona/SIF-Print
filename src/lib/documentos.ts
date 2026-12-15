// Validación de documentos de identidad. La usan el servidor y los componentes
// React (para avisar antes de enviar). Este archivo no importa nada del servidor.

const PESOS_RUC = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
const PREFIJOS_RUC = ['10', '15', '16', '17', '20'];

/**
 * RUC válido: 11 dígitos, prefijo de contribuyente conocido (10, 15, 16, 17 o 20)
 * y dígito verificador correcto (módulo 11). Solo comprueba el formato: no
 * consulta a SUNAT si el RUC existe o está activo.
 */
export function rucValido(ruc: string): boolean {
  if (!/^\d{11}$/.test(ruc) || !PREFIJOS_RUC.includes(ruc.slice(0, 2))) return false;
  const suma = PESOS_RUC.reduce((total, peso, i) => total + peso * Number(ruc[i]), 0);
  const resto = 11 - (suma % 11);
  const verificador = resto === 10 ? 0 : resto === 11 ? 1 : resto;
  return verificador === Number(ruc[10]);
}

/** Motivo por el que no se puede emitir factura a este documento, o null si se puede. */
export function problemaParaFactura(tipoDocumento: string, numeroDocumento: string): string | null {
  if (tipoDocumento !== 'RUC') {
    return `El cliente se identificó con ${tipoDocumento} ${numeroDocumento}. La factura requiere un cliente con RUC; emite una boleta.`;
  }
  if (!rucValido(numeroDocumento)) {
    return `El RUC ${numeroDocumento} no es válido (prefijo o dígito verificador incorrecto). Revisa el RUC del cliente o emite una boleta.`;
  }
  return null;
}
