import type { APIRoute } from 'astro';
import { COOKIE_SESION, cerrarSesion } from '../../../lib/server/auth/sesiones.ts';

// HU0018: finaliza la sesión en el servidor, borra la cookie y vuelve al login.
export const POST: APIRoute = ({ cookies, redirect }) => {
  const token = cookies.get(COOKIE_SESION)?.value;
  if (token) cerrarSesion(token);
  cookies.delete(COOKIE_SESION, { path: '/' });
  return redirect('/login?motivo=salida', 303);
};
