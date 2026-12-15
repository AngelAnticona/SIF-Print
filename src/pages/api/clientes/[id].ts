import type { APIRoute } from 'astro';
import { ErrorDuplicado } from '../../../lib/server/db/conexion.ts';
import { errorValidacion, json, leerJson } from '../../../lib/server/http.ts';
import {
  ErrorIdentidadBloqueada,
  actualizarCliente,
  buscarClientePorDocumento,
} from '../../../lib/server/repositorios/clientes.ts';
import { validarCliente } from '../../../lib/server/validacion.ts';

const NO_ENCONTRADO = { codigo: 'CLIENTE_NO_ENCONTRADO', mensaje: 'No se encontró el cliente. Es posible que ya no exista.' };

// Actualizar datos del cliente: PUT /api/clientes/:id
export const PUT: APIRoute = async ({ params, request }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return json(404, NO_ENCONTRADO);

  const validacion = validarCliente(await leerJson(request));
  if (!validacion.ok) return errorValidacion(validacion.errores);

  try {
    const cliente = actualizarCliente(id, validacion.datos);
    if (!cliente) return json(404, NO_ENCONTRADO);
    return json(200, { cliente, mensaje: `Datos de ${cliente.nombre} actualizados correctamente.` });
  } catch (error) {
    if (error instanceof ErrorIdentidadBloqueada) {
      const mensaje =
        `Este cliente ya tiene ${error.ventas === 1 ? '1 venta registrada' : `${error.ventas} ventas registradas`}: ` +
        'su documento y sus nombres y apellidos (o razón social) no se pueden modificar. ' +
        'Puedes actualizar teléfono, correo y dirección. No se guardaron los cambios.';
      const campos = Object.fromEntries(error.campos.map((campo) => [campo, 'No se puede modificar: el cliente tiene ventas.']));
      return json(409, { codigo: 'IDENTIDAD_BLOQUEADA', mensaje, campos });
    }
    if (error instanceof ErrorDuplicado) {
      const { tipoDocumento, numeroDocumento } = validacion.datos;
      const otro = buscarClientePorDocumento(numeroDocumento);
      const mensaje = `El ${tipoDocumento} ${numeroDocumento} ya está registrado para otro cliente${otro ? ` (${otro.nombre})` : ''}. No se guardaron los cambios.`;
      return json(409, { codigo: 'DOCUMENTO_DUPLICADO', mensaje, campos: { numeroDocumento: mensaje } });
    }
    throw error;
  }
};
