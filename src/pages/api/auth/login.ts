import type { APIRoute } from 'astro';
import { crearHashPassword, verificarPassword } from '../../../lib/server/auth/password.ts';
import { COOKIE_SESION, crearSesion } from '../../../lib/server/auth/sesiones.ts';
import { errorValidacion, json, leerJson } from '../../../lib/server/http.ts';
import { buscarCredencialesPorCorreo } from '../../../lib/server/repositorios/usuarios.ts';
import type { ErroresCampos } from '../../../lib/tipos.ts';

// Hash de relleno: si el correo no existe se verifica igualmente contra él, para
// que la respuesta tarde lo mismo y no revele qué correos están registrados.
let hashSenuelo: Promise<string> | undefined;

export const POST: APIRoute = async ({ request, cookies, url }) => {
  const cuerpo = await leerJson(request);
  const correo = typeof cuerpo.correo === 'string' ? cuerpo.correo.trim().toLowerCase() : '';
  const password = typeof cuerpo.password === 'string' ? cuerpo.password : '';

  const campos: ErroresCampos = {};
  if (!correo) campos.correo = 'Ingresa tu correo.';
  if (!password) campos.password = 'Ingresa tu contraseña.';
  if (Object.keys(campos).length > 0) return errorValidacion(campos);

  const usuario = buscarCredencialesPorCorreo(correo);
  hashSenuelo ??= crearHashPassword('sin-usuario');
  const passwordCorrecta = await verificarPassword(password, usuario?.passwordHash ?? (await hashSenuelo));

  if (!usuario || !passwordCorrecta) {
    return json(401, { codigo: 'CREDENCIALES_INVALIDAS', mensaje: 'Correo o contraseña incorrectos.' });
  }
  if (!usuario.activo) {
    return json(403, {
      codigo: 'CUENTA_INACTIVA',
      mensaje: 'Tu cuenta está desactivada. Comunícate con el administrador para reactivarla.',
    });
  }

  cookies.set(COOKIE_SESION, crearSesion(usuario.id), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: url.protocol === 'https:',
  });
  return json(200, { redirigir: usuario.rutaInicio });
};
