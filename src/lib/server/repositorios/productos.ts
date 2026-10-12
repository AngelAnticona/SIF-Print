import { ErrorDuplicado, esConflictoUnico, obtenerDb, patronContiene } from '../db/conexion.ts';
import type { Producto } from '../../tipos.ts';
import type { DatosProducto } from '../validacion.ts';

interface FilaProducto {
  id: number;
  sku: string;
  nombre: string;
  descripcion: string | null;
  precio_centimos: number;
  disponible: number;
}

const COLUMNAS = 'id, sku, nombre, descripcion, precio_centimos, disponible';

function aProducto(fila: FilaProducto): Producto {
  return {
    id: fila.id,
    sku: fila.sku,
    nombre: fila.nombre,
    descripcion: fila.descripcion,
    precioCentimos: fila.precio_centimos,
    disponible: fila.disponible === 1,
  };
}

export function buscarProductoPorSku(sku: string): Producto | null {
  const fila = obtenerDb().prepare(`SELECT ${COLUMNAS} FROM productos WHERE sku = ?`).get(sku) as
    | FilaProducto
    | undefined;
  return fila ? aProducto(fila) : null;
}

/** Lista los productos por nombre. Con `busqueda`, solo los que la contienen en el SKU o en el nombre. */
export function listarProductos(busqueda = ''): Producto[] {
  const db = obtenerDb();
  const orden = 'ORDER BY nombre COLLATE NOCASE, id';
  const filas = busqueda
    ? db
        .prepare(
          `SELECT ${COLUMNAS} FROM productos
            WHERE sku LIKE @patron ESCAPE '\\' OR nombre LIKE @patron ESCAPE '\\'
            ${orden}`,
        )
        .all({ patron: patronContiene(busqueda) })
    : db.prepare(`SELECT ${COLUMNAS} FROM productos ${orden}`).all();
  return (filas as FilaProducto[]).map(aProducto);
}

/**
 * Guarda el producto. Si no se indicó SKU, el sistema asigna el siguiente
 * correlativo libre con formato PRD-000001. Lanza ErrorDuplicado si el SKU
 * indicado ya existe (lo garantiza la restricción UNIQUE de la tabla).
 */
export function registrarProducto(datos: DatosProducto): Producto {
  const db = obtenerDb();
  const existe = db.prepare('SELECT 1 FROM productos WHERE sku = ?');
  const insertar = db.prepare(
    'INSERT INTO productos (sku, nombre, descripcion, precio_centimos, disponible) VALUES (?, ?, ?, ?, ?)',
  );

  const transaccion = db.transaction((): Producto => {
    let sku = datos.sku;
    if (!sku) {
      let numero = (db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM productos').get() as { n: number }).n;
      do {
        sku = `PRD-${String(numero++).padStart(6, '0')}`;
      } while (existe.get(sku));
    }
    const { lastInsertRowid } = insertar.run(
      sku,
      datos.nombre,
      datos.descripcion,
      datos.precioCentimos,
      datos.disponible ? 1 : 0,
    );
    return aProducto(
      db.prepare(`SELECT ${COLUMNAS} FROM productos WHERE id = ?`).get(lastInsertRowid) as FilaProducto,
    );
  });

  try {
    return transaccion.immediate();
  } catch (error) {
    if (esConflictoUnico(error)) throw new ErrorDuplicado('sku');
    throw error;
  }
}
