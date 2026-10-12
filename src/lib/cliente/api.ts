// Ayudante de los componentes React para llamar a la API del servidor.
import type { ErroresCampos } from '../tipos.ts';

export interface CuerpoError {
  codigo?: string;
  mensaje?: string;
  campos?: ErroresCampos;
}

export interface RespuestaApi<T> {
  ok: boolean;
  estado: number;
  datos: T & CuerpoError;
}

/**
 * Envía una petición JSON al servidor. Si la sesión expiró (HU0018), redirige
 * al inicio de sesión en lugar de devolver el error al formulario.
 */
export async function llamarApi<T = object>(metodo: string, url: string, cuerpo?: unknown): Promise<RespuestaApi<T>> {
  let respuesta: Response;
  try {
    respuesta = await fetch(url, {
      method: metodo,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(cuerpo === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
  } catch {
    return {
      ok: false,
      estado: 0,
      datos: { mensaje: 'No se pudo conectar con el servidor. Inténtalo de nuevo.' } as T & CuerpoError,
    };
  }

  const datos = (await respuesta.json().catch(() => ({}))) as T & CuerpoError;
  if (respuesta.status === 401 && (datos.codigo === 'SESION_EXPIRADA' || datos.codigo === 'NO_AUTENTICADO')) {
    window.location.assign('/login?motivo=expirada');
    // La página está a punto de cambiar: se deja el formulario en espera.
    return new Promise(() => {});
  }
  if (!respuesta.ok && !datos.mensaje) {
    datos.mensaje = 'Ocurrió un error inesperado. Inténtalo de nuevo.';
  }
  return { ok: respuesta.ok, estado: respuesta.status, datos };
}

const FORMATO_SOLES = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });

export function formatoPrecio(centimos: number): string {
  return FORMATO_SOLES.format(centimos / 100);
}
