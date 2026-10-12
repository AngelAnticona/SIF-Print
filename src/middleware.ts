import { defineMiddleware } from 'astro:middleware';
import { accesoRequerido } from './lib/server/auth/permisos.ts';
import { COOKIE_SESION, resolverSesion } from './lib/server/auth/sesiones.ts';
import { json } from './lib/server/http.ts';

const METODOS_SEGUROS = ['GET', 'HEAD', 'OPTIONS'];

/** Las peticiones que modifican datos deben venir del mismo sitio (protección CSRF). */
function esMismoOrigen(request: Request): boolean {
  const origen = request.headers.get('origin');
  const host = request.headers.get('host');
  if (!origen || !host) return false;
  try {
    return new URL(origen).host === host;
  } catch {
    return false;
  }
}

/**
 * Control de acceso central (HU0017, HU0018, HU0019): identifica la sesión,
 * detecta la expiración por inactividad y comprueba el permiso de cada ruta
 * antes de ejecutar la página o el endpoint.
 */
export const onRequest = defineMiddleware(async (context, next) => {
  const { request, url, cookies, locals } = context;
  const ruta = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : '/';
  const esApi = ruta.startsWith('/api/');
  locals.usuario = null;

  if (!METODOS_SEGUROS.includes(request.method) && !esMismoOrigen(request)) {
    return json(403, { codigo: 'ORIGEN_NO_VALIDO', mensaje: 'Petición rechazada: origen no válido.' });
  }

  let sesionExpirada = false;
  const token = cookies.get(COOKIE_SESION)?.value;
  if (token) {
    locals.usuario = resolverSesion(token);
    if (!locals.usuario) {
      sesionExpirada = true;
      cookies.delete(COOKIE_SESION, { path: '/' });
    }
  }

  const acceso = accesoRequerido(request.method, ruta);

  if (acceso !== 'publico') {
    if (!locals.usuario) {
      if (esApi) {
        return json(401, {
          codigo: sesionExpirada ? 'SESION_EXPIRADA' : 'NO_AUTENTICADO',
          mensaje: sesionExpirada ? 'Tu sesión expiró. Vuelve a iniciar sesión.' : 'Debes iniciar sesión.',
        });
      }
      return context.redirect(sesionExpirada ? '/login?motivo=expirada' : '/login');
    }
    if (acceso === null) {
      return esApi ? json(404, { codigo: 'NO_ENCONTRADO', mensaje: 'Recurso no encontrado.' }) : context.rewrite('/404');
    }
    if (acceso !== 'autenticado' && !locals.usuario.permisos.includes(acceso)) {
      return esApi ? json(403, { codigo: 'PERMISO_DENEGADO', mensaje: 'Permiso denegado' }) : context.rewrite('/403');
    }
  }

  const respuesta = await next();
  // Las páginas dependen de la sesión: no deben quedar en caché del navegador.
  respuesta.headers.set('Cache-Control', 'no-store');
  return respuesta;
});
