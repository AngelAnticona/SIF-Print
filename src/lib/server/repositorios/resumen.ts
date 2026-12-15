// Cifras del panel de inicio. Todas se calculan con los datos guardados: si no
// hay registros, el panel muestra cero.
import { obtenerDb } from '../db/conexion.ts';
import { umbralStockBajo } from '../configuracion.ts';
import type { Producto } from '../../tipos.ts';

export interface ResumenVentas {
  cantidad: number;
  totalCentimos: number;
}

/** Ventas confirmadas hoy (fecha local del servidor). Con `usuarioId`, solo las de ese vendedor. */
export function ventasDeHoy(usuarioId?: number): ResumenVentas {
  const filtro = usuarioId === undefined ? '' : 'AND usuario_id = @usuarioId';
  return obtenerDb()
    .prepare(
      `SELECT COUNT(*) AS cantidad, COALESCE(SUM(total_centimos), 0) AS totalCentimos
         FROM ventas
        WHERE date(creada_en, 'localtime') = date('now', 'localtime') ${filtro}`,
    )
    .get(usuarioId === undefined ? {} : { usuarioId }) as ResumenVentas;
}

export interface Conteos {
  productos: number;
  productosConStock: number;
  clientes: number;
  stockBajo: number;
}

export function conteosGenerales(): Conteos {
  return obtenerDb()
    .prepare(
      `SELECT (SELECT COUNT(*) FROM productos) AS productos,
              (SELECT COUNT(*) FROM productos WHERE disponible = 1 AND stock > 0) AS productosConStock,
              (SELECT COUNT(*) FROM clientes) AS clientes,
              (SELECT COUNT(*) FROM productos WHERE stock <= @umbral) AS stockBajo`,
    )
    .get({ umbral: umbralStockBajo() }) as Conteos;
}

export type ProductoStockBajo = Pick<Producto, 'id' | 'sku' | 'nombre' | 'stock'>;

/** Productos con stock bajo, empezando por los que tienen menos unidades. */
export function productosConStockBajo(limite = 5): ProductoStockBajo[] {
  return obtenerDb()
    .prepare(
      `SELECT id, sku, nombre, stock FROM productos
        WHERE stock <= ? ORDER BY stock, nombre COLLATE NOCASE LIMIT ?`,
    )
    .all(umbralStockBajo(), limite) as ProductoStockBajo[];
}
