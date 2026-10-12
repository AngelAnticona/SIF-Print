import type { ErroresCampos, TipoDocumento } from '../tipos.ts';

export type Resultado<T> = { ok: true; datos: T } | { ok: false; errores: ErroresCampos };

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SKU = /^[A-Z0-9][A-Z0-9._-]{2,29}$/;
const PRECIO = /^\d{1,7}([.,]\d{1,2})?$/;
const TELEFONO = /^[0-9+() -]{6,20}$/;

function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim() : '';
}

function resultado<T>(errores: ErroresCampos, datos: T): Resultado<T> {
  return Object.keys(errores).length > 0 ? { ok: false, errores } : { ok: true, datos };
}

// ---------- Productos (HU001) ----------

export interface DatosProducto {
  /** null cuando el SKU debe asignarlo el sistema. */
  sku: string | null;
  nombre: string;
  descripcion: string | null;
  precioCentimos: number;
  disponible: boolean;
}

export function normalizarSku(valor: unknown): string {
  return texto(valor).toUpperCase();
}

export function validarProducto(cuerpo: Record<string, unknown>): Resultado<DatosProducto> {
  const errores: ErroresCampos = {};
  const sku = normalizarSku(cuerpo.sku);
  const nombre = texto(cuerpo.nombre);
  const descripcion = texto(cuerpo.descripcion);
  const precio = texto(cuerpo.precio);

  if (sku && !SKU.test(sku)) {
    errores.sku = 'El SKU debe tener de 3 a 30 caracteres: letras, números, guion, punto o guion bajo.';
  }
  if (!nombre) errores.nombre = 'El nombre es obligatorio.';
  else if (nombre.length > 120) errores.nombre = 'El nombre no puede superar los 120 caracteres.';
  if (descripcion.length > 500) errores.descripcion = 'La descripción no puede superar los 500 caracteres.';

  let precioCentimos = 0;
  if (!precio) errores.precio = 'El precio es obligatorio.';
  else if (!PRECIO.test(precio)) errores.precio = 'Ingresa un precio válido, por ejemplo 12.50.';
  else {
    const [enteros, decimales = ''] = precio.replace(',', '.').split('.');
    precioCentimos = Number(enteros) * 100 + Number(decimales.padEnd(2, '0'));
    if (precioCentimos <= 0) errores.precio = 'El precio debe ser mayor que cero.';
  }

  return resultado(errores, {
    sku: sku || null,
    nombre,
    descripcion: descripcion || null,
    precioCentimos,
    disponible: cuerpo.disponible !== false,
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
