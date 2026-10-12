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
  precioCentimos: number;
  disponible: boolean;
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

/** Errores de validación por campo: { nombreDelCampo: mensaje }. */
export type ErroresCampos = Record<string, string>;
