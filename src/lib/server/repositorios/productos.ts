import { ErrorDuplicado, esConflictoUnico, obtenerDb, patronContiene } from '../db/conexion.ts';
import type { Producto } from '../../tipos.ts';
import type { DatosProducto, DatosProductoEditable } from '../validacion.ts';

interface FilaProducto {
  id: number;
  sku: string;
  nombre: string;
  descripcion: string | null;
  precio_centimos: number;
  disponible: number;
  stock: number;
}

const COLUMNAS = 'id, sku, nombre, descripcion, precio_centimos, disponible, stock';

function aProducto(fila: FilaProducto): Producto {
  return {
    id: fila.id,
    sku: fila.sku,
    nombre: fila.nombre,
    descripcion: fila.descripcion,
    precioCentimos: fila.precio_centimos,
    disponible: fila.disponible === 1,
    stock: fila.stock,
  };
}

export function obtenerProducto(id: number): Producto | null {
  const fila = obtenerDb().prepare(`SELECT ${COLUMNAS} FROM productos WHERE id = ?`).get(id) as
    | FilaProducto
    | undefined;
  return fila ? aProducto(fila) : null;
}

export function buscarProductoPorSku(sku: string): Producto | null {
  const fila = obtenerDb().prepare(`SELECT ${COLUMNAS} FROM productos WHERE sku = ?`).get(sku) as
    | FilaProducto
    | undefined;
  return fila ? aProducto(fila) : null;
}

// Coincidencia en SKU o nombre sin distinguir mayúsculas de minúsculas (también con tildes y eñes).
const COINCIDE = `(minusculas(sku) LIKE minusculas(@patron) ESCAPE '\\'
                 OR minusculas(nombre) LIKE minusculas(@patron) ESCAPE '\\')`;

/** Lista los productos por nombre. Con `busqueda`, solo los que la contienen en el SKU o en el nombre. */
export function listarProductos(busqueda = ''): Producto[] {
  const db = obtenerDb();
  const orden = 'ORDER BY nombre COLLATE NOCASE, id';
  const filas = busqueda
    ? db
        .prepare(`SELECT ${COLUMNAS} FROM productos WHERE ${COINCIDE} ${orden}`)
        .all({ patron: patronContiene(busqueda) })
    : db.prepare(`SELECT ${COLUMNAS} FROM productos ${orden}`).all();
  return (filas as FilaProducto[]).map(aProducto);
}

export const LIMITE_SUGERENCIAS = 8;

/**
 * Sugerencias mientras se escribe: productos cuyo SKU o nombre contiene el
 * texto. Primero el SKU exacto, luego los que empiezan por el texto y después
 * el resto, por nombre.
 */
export function sugerirProductos(texto: string, limite = LIMITE_SUGERENCIAS): Producto[] {
  const filas = obtenerDb()
    .prepare(
      `SELECT ${COLUMNAS} FROM productos
        WHERE ${COINCIDE}
        ORDER BY CASE
                   WHEN minusculas(sku) = minusculas(@texto) THEN 0
                   WHEN minusculas(sku) LIKE minusculas(@prefijo) ESCAPE '\\'
                     OR minusculas(nombre) LIKE minusculas(@prefijo) ESCAPE '\\' THEN 1
                   ELSE 2
                 END,
                 nombre COLLATE NOCASE, id
        LIMIT @limite`,
    )
    .all({
      texto,
      patron: patronContiene(texto),
      // «empieza por»: el patrón «contiene» sin el % inicial.
      prefijo: patronContiene(texto).slice(1),
      limite,
    });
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

/**
 * HU0014: actualiza nombre, descripción, precio (con IGV incluido) y
 * disponibilidad. El SKU y el stock no se modifican aquí: el SKU identifica al
 * producto y el stock solo cambia mediante movimientos. Devuelve null si el
 * producto ya no existe.
 */
export function actualizarProducto(id: number, datos: DatosProductoEditable): Producto | null {
  const { changes } = obtenerDb()
    .prepare(
      `UPDATE productos
          SET nombre = ?, descripcion = ?, precio_centimos = ?, disponible = ?, actualizado_en = datetime('now')
        WHERE id = ?`,
    )
    .run(datos.nombre, datos.descripcion, datos.precioCentimos, datos.disponible ? 1 : 0, id);
  return changes === 1 ? obtenerProducto(id) : null;
}
