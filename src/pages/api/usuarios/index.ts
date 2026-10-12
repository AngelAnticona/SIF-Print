import type { APIRoute } from 'astro';
import { crearHashPassword } from '../../../lib/server/auth/password.ts';
import { ErrorDuplicado } from '../../../lib/server/db/conexion.ts';
import { errorValidacion, json, leerJson } from '../../../lib/server/http.ts';
import { crearUsuario, listarRoles } from '../../../lib/server/repositorios/usuarios.ts';
import { validarUsuarioNuevo } from '../../../lib/server/validacion.ts';

// HU0016: POST /api/usuarios
export const POST: APIRoute = async ({ request }) => {
  const rolesValidos = listarRoles().map((rol) => rol.id);
  const validacion = validarUsuarioNuevo(await leerJson(request), rolesValidos);
  if (!validacion.ok) return errorValidacion(validacion.errores);

  const { nombre, correo, password, rolId } = validacion.datos;
  try {
    const usuario = crearUsuario({ nombre, correo, rolId, passwordHash: await crearHashPassword(password) });
    return json(201, { usuario, mensaje: `Cuenta creada para ${usuario.nombre} con el rol ${usuario.rolNombre}.` });
  } catch (error) {
    if (error instanceof ErrorDuplicado) {
      const mensaje = `El correo ${correo} ya está en uso.`;
      return json(409, { codigo: 'CORREO_DUPLICADO', mensaje, campos: { correo: mensaje } });
    }
    throw error;
  }
};
