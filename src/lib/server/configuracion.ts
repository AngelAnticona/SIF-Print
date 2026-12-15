// Parámetros del sistema que el equipo puede revisar. Se documentan en el README.

// Carga el archivo local `.env` (si existe) en process.env, sin sobrescribir las
// variables ya definidas en el entorno. El archivo no se versiona (.gitignore).
// Su contenido nunca se registra ni se muestra.
const globalConfig = globalThis as typeof globalThis & { __sifPrintEnvCargado?: boolean };
if (!globalConfig.__sifPrintEnvCargado) {
  globalConfig.__sifPrintEnvCargado = true;
  try {
    process.loadEnvFile('.env');
  } catch {
    // Sin archivo .env: se usan solo las variables del entorno.
  }
}

const STOCK_BAJO_POR_DEFECTO = 5;

/**
 * Umbral de stock bajo (HU009): un producto se considera con stock bajo cuando
 * le quedan esta cantidad de unidades o menos. Por defecto 5; configurable con
 * la variable de entorno STOCK_BAJO_UMBRAL (número entero mayor o igual a 0).
 */
export function umbralStockBajo(): number {
  const valor = Number(process.env.STOCK_BAJO_UMBRAL);
  return Number.isInteger(valor) && valor >= 0 ? valor : STOCK_BAJO_POR_DEFECTO;
}

/** Máximo de unidades por línea de venta y por ingreso de stock. */
export const CANTIDAD_MAXIMA = 100_000;

/**
 * Datos del emisor que se copian en cada comprobante (HU006, HU007). Deben ser
 * los de la organización configurada en APISUNAT: APISUNAT firma el XML con el
 * RUC de esa organización, no con estos datos. Se guardan para mostrarlos y
 * para que el comprobante conserve con qué datos se emitió.
 */
export interface Emisor {
  ruc: string;
  razonSocial: string;
  direccion: string;
}

/** Emisor definido con EMISOR_RUC, EMISOR_RAZON_SOCIAL y EMISOR_DIRECCION, o null si falta alguno. */
export function emisorConfigurado(): Emisor | null {
  const ruc = process.env.EMISOR_RUC?.trim();
  const razonSocial = process.env.EMISOR_RAZON_SOCIAL?.trim();
  const direccion = process.env.EMISOR_DIRECCION?.trim();
  return ruc && razonSocial && direccion ? { ruc, razonSocial, direccion } : null;
}

/**
 * URL del ambiente de PRUEBAS (sandbox) de APISUNAT, según su documentación
 * (https://docs.apisunat.pe/configuracion-api). Es fija a propósito: SIF-Print
 * no emite en producción y no hay ninguna variable para cambiarla.
 */
export const APISUNAT_URL_PRUEBAS = 'https://sandbox.apisunat.pe';

const TIEMPO_ESPERA_POR_DEFECTO_MS = 20_000;

export interface ConfiguracionApisunat {
  token: string;
  emisor: Emisor;
  series: { boleta: string; factura: string };
  tiempoEsperaMs: number;
}

/**
 * Estado de la integración con APISUNAT. `faltantes` lista, por NOMBRE, las
 * variables que faltan o no son válidas; nunca incluye valores. Mientras falte
 * algo no se envía nada a APISUNAT.
 */
export function configuracionApisunat():
  | { configurada: true; config: ConfiguracionApisunat }
  | { configurada: false; faltantes: string[] } {
  const faltantes: string[] = [];
  const token = process.env.APISUNAT_TOKEN?.trim() ?? '';
  if (!token) faltantes.push('APISUNAT_TOKEN');

  const ruc = process.env.EMISOR_RUC?.trim() ?? '';
  if (!/^\d{11}$/.test(ruc)) faltantes.push('EMISOR_RUC (11 dígitos)');
  if (!process.env.EMISOR_RAZON_SOCIAL?.trim()) faltantes.push('EMISOR_RAZON_SOCIAL');
  if (!process.env.EMISOR_DIRECCION?.trim()) faltantes.push('EMISOR_DIRECCION');

  // Series de la organización en APISUNAT: 4 caracteres; la de boleta empieza
  // con B y la de factura con F (formato de SUNAT). Por defecto, las de los
  // ejemplos de la documentación.
  const boleta = (process.env.APISUNAT_SERIE_BOLETA?.trim() || 'B001').toUpperCase();
  const factura = (process.env.APISUNAT_SERIE_FACTURA?.trim() || 'F001').toUpperCase();
  if (!/^B[A-Z0-9]{3}$/.test(boleta)) faltantes.push('APISUNAT_SERIE_BOLETA (4 caracteres, empieza con B)');
  if (!/^F[A-Z0-9]{3}$/.test(factura)) faltantes.push('APISUNAT_SERIE_FACTURA (4 caracteres, empieza con F)');

  const espera = Number(process.env.APISUNAT_TIEMPO_ESPERA_MS);
  const tiempoEsperaMs =
    Number.isInteger(espera) && espera >= 1000 && espera <= 120_000 ? espera : TIEMPO_ESPERA_POR_DEFECTO_MS;

  if (faltantes.length > 0) return { configurada: false, faltantes };
  return {
    configurada: true,
    config: { token, emisor: emisorConfigurado()!, series: { boleta, factura }, tiempoEsperaMs },
  };
}
