import type { APIRoute } from 'astro';
import { ErrorDuplicado } from '../../lib/server/db/conexion.ts';
import { errorValidacion, json, leerJson } from '../../lib/server/http.ts';
import { buscarClientePorDocumento, registrarCliente } from '../../lib/server/repositorios/clientes.ts';
import { validarCliente } from '../../lib/server/validacion.ts';

// HU003: POST /api/clientes
export const POST: APIRoute = async ({ request }) => {
  const validacion = validarCliente(await leerJson(request));
  if (!validacion.ok) return errorValidacion(validacion.errores);

  try {
    const cliente = registrarCliente(validacion.datos);
    return json(201, { cliente, mensaje: `Cliente ${cliente.nombre} registrado correctamente.` });
  } catch (error) {
    if (error instanceof ErrorDuplicado) {
      // Se devuelven los datos ya guardados para que el vendedor no lo duplique.
      const { tipoDocumento, numeroDocumento } = validacion.datos;
      return json(409, {
        codigo: 'CLIENTE_EXISTENTE',
        mensaje: `Ya existe un cliente registrado con el ${tipoDocumento} ${numeroDocumento}.`,
        cliente: buscarClientePorDocumento(numeroDocumento),
      });
    }
    throw error;
  }
};
