import type { APIRoute } from 'astro';
import { errorValidacion, json, leerJson } from '../../../lib/server/http.ts';
import { actualizarUsuario, listarRoles, obtenerUsuario } from '../../../lib/server/repositorios/usuarios.ts';
import { validarUsuarioEditado } from '../../../lib/server/validacion.ts';

// HU0019: PUT /api/usuarios/:id — edita nombre, rol y estado de la cuenta.
export const PUT: APIRoute = async ({ params, request, locals }) => {
  const id = Number(params.id);
  const actual = obtenerUsuario(id);
  if (!actual) return json(404, { codigo: 'USUARIO_NO_ENCONTRADO', mensaje: 'El usuario no existe.' });

  const rolesValidos = listarRoles().map((rol) => rol.id);
  const validacion = validarUsuarioEditado(await leerJson(request), rolesValidos);
  if (!validacion.ok) return errorValidacion(validacion.errores);

  // Evita que el administrador se quede sin acceso por error.
  const esPropio = locals.usuario?.id === id;
  if (esPropio && (!validacion.datos.activo || validacion.datos.rolId !== actual.rolId)) {
    return json(409, {
      codigo: 'CAMBIO_NO_PERMITIDO',
      mensaje: 'No puedes cambiar tu propio rol ni desactivar tu propia cuenta.',
    });
  }

  const usuario = actualizarUsuario(id, validacion.datos);
  return json(200, { usuario, mensaje: 'Cambios guardados.' });
};
