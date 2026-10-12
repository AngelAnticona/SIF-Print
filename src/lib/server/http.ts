import type { ErroresCampos } from '../tipos.ts';

/** Respuesta JSON con el código de estado indicado. */
export function json(estado: number, cuerpo: unknown): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** Lee el cuerpo JSON de la petición; devuelve {} si no es un objeto JSON válido. */
export async function leerJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const cuerpo: unknown = await request.json();
    return cuerpo !== null && typeof cuerpo === 'object' && !Array.isArray(cuerpo)
      ? (cuerpo as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** Respuesta 400 con los errores por campo. */
export function errorValidacion(campos: ErroresCampos): Response {
  return json(400, {
    codigo: 'DATOS_INVALIDOS',
    mensaje: 'Revisa los campos marcados antes de continuar.',
    campos,
  });
}
