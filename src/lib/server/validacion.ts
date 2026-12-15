import type { ErroresCampos, TipoDocumento } from '../tipos.ts';
import { CANTIDAD_MAXIMA } from './configuracion.ts';

export type Resultado<T> = { ok: true; datos: T } | { ok: false; errores: ErroresCampos };

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SKU = /^[A-Z0-9][A-Z0-9._-]{2,29}$/;
// Precio con IGV incluido: hasta 7 cifras enteras y como máximo 2 decimales.
const PRECIO = /^\d{1,7}([.,]\d{1,2})?$/;
const TELEFONO = /^[0-9+() -]{6,20}$/;

function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim() : '';
}

function resultado<T>(errores: ErroresCampos, datos: T): Resultado<T> {
  return Object.keys(errores).length > 0 ? { ok: false, errores } : { ok: true, datos };
}

// ---------- Productos (HU001, HU0014) ----------

export interface DatosProductoEditable {
  nombre: string;
  descripcion: string | null;
  /** Precio de venta final, con IGV incluido. */
  precioCentimos: number;
  disponible: boolean;
}

export interface DatosProducto extends DatosProductoEditable {
  /** null cuando el SKU debe asignarlo el sistema. */
  sku: string | null;
}

export function normalizarSku(valor: unknown): string {
  return texto(valor).toUpperCase();
}

/**
 * Convierte el precio escrito (con IGV incluido) a céntimos enteros. Admite solo
 * dígitos y hasta dos decimales, con punto o coma: nada de letras, signos ni
 * notación científica. Devuelve el mensaje de error si no es válido.
 */
export function precioACentimos(valor: unknown): number | string {
  const precio = typeof valor === 'number' ? String(valor) : texto(valor);
  if (!precio) return 'El precio de venta es obligatorio.';
  if (precio.startsWith('-')) return 'El precio no puede ser negativo.';
  if (/^\d+[.,]\d{3,}$/.test(precio)) return 'El precio admite como máximo dos decimales.';
  if (!PRECIO.test(precio)) return 'El precio solo admite números y hasta dos decimales, por ejemplo 12.50.';
  const [enteros, decimales = ''] = precio.replace(',', '.').split('.');
  const centimos = Number(enteros) * 100 + Number(decimales.padEnd(2, '0'));
  return centimos > 0 ? centimos : 'El precio debe ser mayor que cero.';
}

function validarCamposEditables(cuerpo: Record<string, unknown>, errores: ErroresCampos): DatosProductoEditable {
  const nombre = texto(cuerpo.nombre);
  const descripcion = texto(cuerpo.descripcion);

  if (!nombre) errores.nombre = 'El nombre es obligatorio.';
  else if (nombre.length > 120) errores.nombre = 'El nombre no puede superar los 120 caracteres.';
  if (descripcion.length > 500) errores.descripcion = 'La descripción no puede superar los 500 caracteres.';

  const precio = precioACentimos(cuerpo.precio);
  if (typeof precio === 'string') errores.precio = precio;

  return {
    nombre,
    descripcion: descripcion || null,
    precioCentimos: typeof precio === 'number' ? precio : 0,
    disponible: cuerpo.disponible !== false,
  };
}

export function validarProducto(cuerpo: Record<string, unknown>): Resultado<DatosProducto> {
  const errores: ErroresCampos = {};
  const sku = normalizarSku(cuerpo.sku);
  if (sku && !SKU.test(sku)) {
    errores.sku = 'El SKU debe tener de 3 a 30 caracteres: letras, números, guion, punto o guion bajo.';
  }
  const editables = validarCamposEditables(cuerpo, errores);
  return resultado(errores, { sku: sku || null, ...editables });
}

/** HU0014: el SKU identifica al producto y no se edita, así que no se lee del cuerpo. */
export function validarProductoEditado(cuerpo: Record<string, unknown>): Resultado<DatosProductoEditable> {
  const errores: ErroresCampos = {};
  const editables = validarCamposEditables(cuerpo, errores);
  return resultado(errores, editables);
}

/** Cantidad de unidades: entero entre 1 y CANTIDAD_MAXIMA. Devuelve el mensaje de error si no es válida. */
export function validarCantidad(valor: unknown): number | string {
  const textoCantidad = typeof valor === 'number' ? String(valor) : texto(valor);
  if (!textoCantidad) return 'La cantidad es obligatoria.';
  if (!/^-?\d+$/.test(textoCantidad)) return 'La cantidad debe ser un número entero de unidades.';
  const cantidad = Number(textoCantidad);
  if (cantidad <= 0) return 'La cantidad debe ser mayor que cero.';
  if (cantidad > CANTIDAD_MAXIMA) return `La cantidad no puede superar ${CANTIDAD_MAXIMA.toLocaleString('es-PE')} unidades.`;
  return cantidad;
}

function idPositivo(valor: unknown): number | null {
  const id = typeof valor === 'string' && valor.trim() !== '' ? Number(valor) : valor;
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null;
}

// ---------- Ingreso de stock (historia nueva de Sprint 2) ----------

export interface DatosIngreso {
  productoId: number;
  cantidad: number;
  motivo: string;
}

export function validarIngreso(cuerpo: Record<string, unknown>): Resultado<DatosIngreso> {
  const errores: ErroresCampos = {};
  const productoId = idPositivo(cuerpo.productoId);
  const cantidad = validarCantidad(cuerpo.cantidad);
  const motivo = texto(cuerpo.motivo);

  if (productoId === null) errores.productoId = 'Selecciona el producto.';
  if (typeof cantidad === 'string') errores.cantidad = cantidad;
  if (!motivo) errores.motivo = 'El motivo es obligatorio.';
  else if (motivo.length > 200) errores.motivo = 'El motivo no puede superar los 200 caracteres.';

  return resultado(errores, {
    productoId: productoId ?? 0,
    cantidad: typeof cantidad === 'number' ? cantidad : 0,
    motivo,
  });
}

// ---------- Reversión de un ingreso de stock ----------

export interface DatosReversion {
  motivo: string;
}

export function validarReversion(cuerpo: Record<string, unknown>): Resultado<DatosReversion> {
  const errores: ErroresCampos = {};
  const motivo = texto(cuerpo.motivo);
  if (!motivo) errores.motivo = 'Indica el motivo de la reversión.';
  else if (motivo.length > 200) errores.motivo = 'El motivo no puede superar los 200 caracteres.';
  return resultado(errores, { motivo });
}

// ---------- Corrección de la cantidad de un ingreso de stock ----------

export interface DatosCorreccion {
  /** Cantidad que debió registrarse en el ingreso. */
  cantidadCorregida: number;
  /** Cantidad que el usuario vio registrada al revisar (para detectar cambios concurrentes). */
  cantidadRegistrada: number;
  motivo: string;
}

export function validarCorreccion(cuerpo: Record<string, unknown>): Resultado<DatosCorreccion> {
  const errores: ErroresCampos = {};
  const cantidadCorregida = validarCantidad(cuerpo.cantidadCorregida);
  const cantidadRegistrada = validarCantidad(cuerpo.cantidadRegistrada);
  const motivo = texto(cuerpo.motivo);

  if (typeof cantidadCorregida === 'string') errores.cantidadCorregida = cantidadCorregida;
  else if (cantidadCorregida === cantidadRegistrada) {
    errores.cantidadCorregida = 'La cantidad corregida es igual a la registrada: no hay nada que corregir.';
  }
  if (typeof cantidadRegistrada === 'string') errores.cantidadRegistrada = 'Falta la cantidad registrada del ingreso.';
  if (!motivo) errores.motivo = 'Indica el motivo de la corrección.';
  else if (motivo.length > 200) errores.motivo = 'El motivo no puede superar los 200 caracteres.';

  return resultado(errores, {
    cantidadCorregida: typeof cantidadCorregida === 'number' ? cantidadCorregida : 0,
    cantidadRegistrada: typeof cantidadRegistrada === 'number' ? cantidadRegistrada : 0,
    motivo,
  });
}

// ---------- Ventas (HU004, HU0012) ----------

export const LONGITUD_MAXIMA_DETALLES = 1000;

export interface DatosVenta {
  clienteId: number;
  metodoPago: string;
  detallesAdicionales?: string | null;
  /** Una entrada por producto: las cantidades repetidas se suman. */
  lineas: { productoId: number; cantidad: number }[];
}

export function validarDetallesAdicionales(cuerpo: Record<string, unknown>): Resultado<string | null> {
  const errores: ErroresCampos = {};
  const detalles = texto(cuerpo.detallesAdicionales);
  if (detalles.length > LONGITUD_MAXIMA_DETALLES) {
    errores.detallesAdicionales = `Los detalles adicionales no pueden superar los ${LONGITUD_MAXIMA_DETALLES} caracteres.`;
  }
  return resultado(errores, detalles || null);
}

export function validarVenta(cuerpo: Record<string, unknown>, metodosValidos: string[]): Resultado<DatosVenta> {
  const errores: ErroresCampos = {};
  const clienteId = idPositivo(cuerpo.clienteId);
  const metodoPago = texto(cuerpo.metodoPago);
  const entrada = Array.isArray(cuerpo.lineas) ? cuerpo.lineas : [];
  const validacionDetalles = validarDetallesAdicionales(cuerpo);
  if (!validacionDetalles.ok) Object.assign(errores, validacionDetalles.errores);

  if (clienteId === null) errores.clienteId = 'Selecciona el cliente de la venta.';
  if (!metodoPago) errores.metodoPago = 'Selecciona el método de pago.';
  else if (!metodosValidos.includes(metodoPago)) errores.metodoPago = 'Selecciona un método de pago válido.';

  const cantidades = new Map<number, number>();
  if (entrada.length === 0) errores.lineas = 'Agrega al menos un producto a la venta.';
  entrada.forEach((linea: unknown, indice) => {
    const datos = (linea !== null && typeof linea === 'object' ? linea : {}) as Record<string, unknown>;
    const productoId = idPositivo(datos.productoId);
    const cantidad = validarCantidad(datos.cantidad);
    if (productoId === null) errores[`lineas.${indice}`] = 'Producto no válido.';
    else if (typeof cantidad === 'string') errores[`lineas.${indice}`] = cantidad;
    else cantidades.set(productoId, (cantidades.get(productoId) ?? 0) + cantidad);
  });

  return resultado(errores, {
    clienteId: clienteId ?? 0,
    metodoPago,
    detallesAdicionales: validacionDetalles.ok ? validacionDetalles.datos : null,
    lineas: [...cantidades].map(([productoId, cantidad]) => ({ productoId, cantidad })),
  });
}

// ---------- Clientes (HU003) ----------

export interface DatosCliente {
  tipoDocumento: TipoDocumento;
  numeroDocumento: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
}

export function validarCliente(cuerpo: Record<string, unknown>): Resultado<DatosCliente> {
  const errores: ErroresCampos = {};
  const tipo = texto(cuerpo.tipoDocumento).toUpperCase();
  const numero = texto(cuerpo.numeroDocumento);
  const nombre = texto(cuerpo.nombre);
  const telefono = texto(cuerpo.telefono);
  const correo = texto(cuerpo.correo).toLowerCase();
  const direccion = texto(cuerpo.direccion);

  if (tipo !== 'DNI' && tipo !== 'RUC') errores.tipoDocumento = 'Selecciona DNI o RUC.';
  if (!numero) errores.numeroDocumento = 'El número de documento es obligatorio.';
  else if (tipo === 'DNI' && !/^\d{8}$/.test(numero)) errores.numeroDocumento = 'El DNI debe tener 8 dígitos.';
  else if (tipo === 'RUC' && !/^\d{11}$/.test(numero)) errores.numeroDocumento = 'El RUC debe tener 11 dígitos.';

  if (!nombre) errores.nombre = 'El nombre o razón social es obligatorio.';
  else if (nombre.length > 150) errores.nombre = 'El nombre no puede superar los 150 caracteres.';
  if (telefono && !TELEFONO.test(telefono)) errores.telefono = 'Ingresa un teléfono válido.';
  if (correo && (!CORREO.test(correo) || correo.length > 254)) errores.correo = 'Ingresa un correo válido.';
  if (direccion.length > 200) errores.direccion = 'La dirección no puede superar los 200 caracteres.';

  return resultado(errores, {
    tipoDocumento: tipo as TipoDocumento,
    numeroDocumento: numero,
    nombre,
    telefono: telefono || null,
    correo: correo || null,
    direccion: direccion || null,
  });
}

// ---------- Usuarios (HU0016, HU0019) ----------

export const LONGITUD_MINIMA_PASSWORD = 8;

export interface DatosUsuarioNuevo {
  nombre: string;
  correo: string;
  password: string;
  rolId: number;
}

function validarNombreYRol(cuerpo: Record<string, unknown>, rolesValidos: number[], errores: ErroresCampos) {
  const nombre = texto(cuerpo.nombre);
  const rolId = Number(cuerpo.rolId);
  if (!nombre) errores.nombre = 'El nombre es obligatorio.';
  else if (nombre.length > 120) errores.nombre = 'El nombre no puede superar los 120 caracteres.';
  if (cuerpo.rolId === undefined || cuerpo.rolId === null || cuerpo.rolId === '') errores.rolId = 'El rol es obligatorio.';
  else if (!rolesValidos.includes(rolId)) errores.rolId = 'Selecciona un rol válido.';
  return { nombre, rolId };
}

export function validarUsuarioNuevo(cuerpo: Record<string, unknown>, rolesValidos: number[]): Resultado<DatosUsuarioNuevo> {
  const errores: ErroresCampos = {};
  const { nombre, rolId } = validarNombreYRol(cuerpo, rolesValidos, errores);
  const correo = texto(cuerpo.correo).toLowerCase();
  // La contraseña no se recorta: los espacios forman parte de ella.
  const password = typeof cuerpo.password === 'string' ? cuerpo.password : '';

  if (!correo) errores.correo = 'El correo es obligatorio.';
  else if (!CORREO.test(correo) || correo.length > 254) errores.correo = 'Ingresa un correo válido.';
  if (!password) errores.password = 'La contraseña es obligatoria.';
  else if (password.length < LONGITUD_MINIMA_PASSWORD) {
    errores.password = `La contraseña debe tener al menos ${LONGITUD_MINIMA_PASSWORD} caracteres.`;
  } else if (password.length > 200) errores.password = 'La contraseña no puede superar los 200 caracteres.';

  return resultado(errores, { nombre, correo, password, rolId });
}

export interface DatosUsuarioEditado {
  nombre: string;
  rolId: number;
  activo: boolean;
}

export function validarUsuarioEditado(cuerpo: Record<string, unknown>, rolesValidos: number[]): Resultado<DatosUsuarioEditado> {
  const errores: ErroresCampos = {};
  const { nombre, rolId } = validarNombreYRol(cuerpo, rolesValidos, errores);
  if (typeof cuerpo.activo !== 'boolean') errores.activo = 'Indica si la cuenta está activa.';
  return resultado(errores, { nombre, rolId, activo: cuerpo.activo === true });
}

// ---------- Sprint 4: filtros por fecha (HU0011, HU0013, HU0020) ----------

/** Fecha AAAA-MM-DD válida del calendario, o undefined. */
function fechaValida(valor: string | null): string | undefined {
  const texto = valor?.trim() ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return undefined;
  const fecha = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto ? texto : undefined;
}

/**
 * Lee `desde` y `hasta` de la URL. Con solo una de las dos fechas se filtra
 * ese único día. Si «desde» es posterior a «hasta», se informa el error y no
 * se filtra por fecha. Las fechas no válidas se ignoran con un aviso.
 */
export function leerRangoFechas(parametros: URLSearchParams): { desde?: string; hasta?: string; error?: string } {
  const textoDesde = parametros.get('desde')?.trim() ?? '';
  const textoHasta = parametros.get('hasta')?.trim() ?? '';
  let desde = fechaValida(textoDesde);
  let hasta = fechaValida(textoHasta);
  if ((textoDesde && !desde) || (textoHasta && !hasta)) {
    return { error: 'La fecha ingresada no es válida. Usa el formato AAAA-MM-DD.' };
  }
  if (desde && !hasta) hasta = desde;
  if (hasta && !desde) desde = hasta;
  if (desde && hasta && desde > hasta) {
    return { error: '«Desde» no puede ser posterior a «Hasta». Corrige el rango de fechas.' };
  }
  return { desde, hasta };
}

/** Motivo de anulación (HU0015): obligatorio, entre 3 y 100 caracteres. */
export function validarMotivoAnulacion(datos: Record<string, unknown>):
  | { ok: true; motivo: string }
  | { ok: false; errores: ErroresCampos } {
  const motivo = typeof datos.motivo === 'string' ? datos.motivo.trim().replace(/\s+/g, ' ') : '';
  if (motivo.length < 3) return { ok: false, errores: { motivo: 'Indica el motivo de la anulación (mínimo 3 caracteres).' } };
  if (motivo.length > 100) return { ok: false, errores: { motivo: 'El motivo admite como máximo 100 caracteres.' } };
  return { ok: true, motivo };
}
