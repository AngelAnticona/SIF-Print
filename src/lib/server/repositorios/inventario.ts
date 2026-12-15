import type Database from 'better-sqlite3';
import { ErrorNoEncontrado, obtenerDb, patronContiene } from '../db/conexion.ts';
import { umbralStockBajo } from '../configuracion.ts';
import { listarProductos, obtenerProducto } from './productos.ts';
import { registrarAuditoria } from './auditoria.ts';
import type { MovimientoStock, Producto, TipoMovimiento } from '../../tipos.ts';
import type { DatosCorreccion, DatosIngreso, DatosReversion } from '../validacion.ts';

/** Se lanza cuando un movimiento dejaría el stock por debajo de cero (HU009). */
export class ErrorStockInsuficiente extends Error {
  productoId: number;
  disponible: number;

  constructor(productoId: number, disponible: number) {
    super(`Stock insuficiente para el producto ${productoId}`);
    this.name = 'ErrorStockInsuficiente';
    this.productoId = productoId;
    this.disponible = disponible;
  }
}

export type MotivoRechazoReversion = 'NO_REVERTIBLE' | 'YA_REVERTIDO';

/** Se lanza cuando un movimiento no puede revertirse (no es un ingreso manual o ya se revirtió). */
export class ErrorReversion extends Error {
  codigo: MotivoRechazoReversion;
  revertidoPorId: number | null;

  constructor(codigo: MotivoRechazoReversion, revertidoPorId: number | null = null) {
    super(codigo === 'YA_REVERTIDO' ? 'El ingreso ya fue revertido' : 'El movimiento no es un ingreso manual');
    this.name = 'ErrorReversion';
    this.codigo = codigo;
    this.revertidoPorId = revertidoPorId;
  }
}

export type MotivoRechazoCorreccion = 'NO_CORREGIBLE' | 'YA_REVERTIDO' | 'SIN_CAMBIO' | 'CANTIDAD_DESACTUALIZADA';

/** Se lanza cuando la corrección de un ingreso no puede aplicarse (no se cambia nada). */
export class ErrorCorreccion extends Error {
  codigo: MotivoRechazoCorreccion;
  /** Cantidad que registra el ingreso actualmente (la original o la de la última corrección). */
  cantidadVigente: number | null;

  constructor(codigo: MotivoRechazoCorreccion, cantidadVigente: number | null = null) {
    super(`No se puede corregir el ingreso: ${codigo}`);
    this.name = 'ErrorCorreccion';
    this.codigo = codigo;
    this.cantidadVigente = cantidadVigente;
  }
}

interface MovimientoBase {
  productoId: number;
  motivo: string;
  usuarioId: number;
}

type Movimiento =
  | (MovimientoBase & {
      tipo: 'ingreso' | 'venta' | 'reversion';
      cantidad: number;
      ventaId?: number | null;
      movimientoRevertidoId?: number | null;
    })
  | (MovimientoBase & {
      /** Rectifica la cantidad de un ingreso: suma o resta `cantidadCorregida - cantidadAnterior`. */
      tipo: 'ajuste';
      movimientoCorregidoId: number;
      cantidadAnterior: number;
      cantidadCorregida: number;
    });

/** Unidades que el movimiento suma (positivo) o resta (negativo) al stock. */
function variacionDe(movimiento: Movimiento): number {
  switch (movimiento.tipo) {
    case 'ingreso':
      return movimiento.cantidad;
    case 'ajuste':
      return movimiento.cantidadCorregida - movimiento.cantidadAnterior;
    default:
      // La venta y la reversión de un ingreso restan.
      return -movimiento.cantidad;
  }
}

/**
 * Suma o resta unidades y guarda el movimiento. Debe llamarse DENTRO de una
 * transacción: si algo falla después, el cambio de stock se revierte junto con
 * el resto. Nunca deja el stock negativo (además lo impide un CHECK de la tabla).
 */
export function aplicarMovimiento(
  db: Database.Database,
  movimiento: Movimiento,
): { id: number; anterior: number; resultante: number } {
  const fila = db.prepare('SELECT stock FROM productos WHERE id = ?').get(movimiento.productoId) as
    | { stock: number }
    | undefined;
  if (!fila) throw new ErrorNoEncontrado('producto');

  const variacion = variacionDe(movimiento);
  if (!Number.isInteger(variacion) || variacion === 0) throw new Error('El movimiento no cambia el stock.');
  const resultante = fila.stock + variacion;
  if (resultante < 0) throw new ErrorStockInsuficiente(movimiento.productoId, fila.stock);

  const { changes } = db
    .prepare(`UPDATE productos SET stock = ?, actualizado_en = datetime('now') WHERE id = ? AND stock = ?`)
    .run(resultante, movimiento.productoId, fila.stock);
  if (changes !== 1) throw new Error('El stock cambió durante la operación.');

  const ajuste = movimiento.tipo === 'ajuste' ? movimiento : null;
  const otro = movimiento.tipo === 'ajuste' ? null : movimiento;
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO movimientos_stock
         (producto_id, tipo, cantidad, stock_anterior, stock_resultante, motivo, usuario_id, venta_id,
          movimiento_revertido_id, movimiento_corregido_id, cantidad_anterior, cantidad_corregida)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      movimiento.productoId,
      movimiento.tipo,
      Math.abs(variacion),
      fila.stock,
      resultante,
      movimiento.motivo,
      movimiento.usuarioId,
      otro?.ventaId ?? null,
      otro?.movimientoRevertidoId ?? null,
      ajuste?.movimientoCorregidoId ?? null,
      ajuste?.cantidadAnterior ?? null,
      ajuste?.cantidadCorregida ?? null,
    );
  const id = Number(lastInsertRowid);

  // HU0020: los cambios manuales de stock quedan en la auditoría (en la misma
  // transacción). Las salidas por venta las registra la venta, con su detalle.
  if (movimiento.tipo !== 'venta') {
    const producto = db.prepare('SELECT sku, nombre FROM productos WHERE id = ?').get(movimiento.productoId) as {
      sku: string;
      nombre: string;
    };
    const titulo = { ingreso: 'Ingreso de stock', reversion: 'Reversión de ingreso', ajuste: 'Corrección de ingreso' }[
      movimiento.tipo
    ];
    const referencia =
      ajuste !== null
        ? ` del ingreso N.° ${ajuste.movimientoCorregidoId} (${ajuste.cantidadAnterior} → ${ajuste.cantidadCorregida} u.)`
        : otro?.movimientoRevertidoId
          ? ` del ingreso N.° ${otro.movimientoRevertidoId}`
          : '';
    registrarAuditoria(db, {
      usuarioId: movimiento.usuarioId,
      accion: { ingreso: 'stock.ingreso', reversion: 'stock.reversion', ajuste: 'stock.correccion' }[movimiento.tipo],
      entidad: 'producto',
      entidadId: movimiento.productoId,
      descripcion:
        `${titulo} N.° ${id}${referencia} · ${producto.sku} ${producto.nombre} · ` +
        `${variacion > 0 ? '+' : ''}${variacion} u. · stock ${fila.stock} → ${resultante} · motivo: ${movimiento.motivo}`,
      detalle: {
        movimientoId: id,
        variacion,
        stockAnterior: fila.stock,
        stockResultante: resultante,
        motivo: movimiento.motivo,
        movimientoRevertidoId: otro?.movimientoRevertidoId ?? null,
        movimientoCorregidoId: ajuste?.movimientoCorregidoId ?? null,
      },
    });
  }
  return { id, anterior: fila.stock, resultante };
}

/** Ingreso de stock: aumenta el stock y guarda el movimiento en una sola transacción. */
export function registrarIngreso(datos: DatosIngreso, usuarioId: number): Producto {
  const db = obtenerDb();
  db.transaction(() => {
    aplicarMovimiento(db, { ...datos, tipo: 'ingreso', usuarioId });
  }).immediate();
  return obtenerProducto(datos.productoId)!;
}

interface IngresoVigente {
  id: number;
  productoId: number;
  /** Cantidad registrada originalmente (nunca cambia). */
  cantidadOriginal: number;
  /** Cantidad que registra hoy: la de la última corrección, o la original si no se corrigió. */
  cantidadVigente: number;
  /** Id de la reversión, si el ingreso ya se revirtió. */
  revertidoPorId: number | null;
}

/**
 * Lee un ingreso con su cantidad vigente. Lanza ErrorNoEncontrado si el
 * movimiento no existe y devuelve null si existe pero no es un ingreso.
 */
function leerIngreso(db: Database.Database, movimientoId: number): IngresoVigente | null {
  const fila = db
    .prepare(
      `SELECT m.id, m.producto_id, m.tipo, m.cantidad,
              (SELECT c.cantidad_corregida FROM movimientos_stock c
                WHERE c.movimiento_corregido_id = m.id ORDER BY c.id DESC LIMIT 1) AS cantidad_corregida,
              (SELECT r.id FROM movimientos_stock r WHERE r.movimiento_revertido_id = m.id) AS revertido_por_id
         FROM movimientos_stock m
        WHERE m.id = ?`,
    )
    .get(movimientoId) as
    | {
        id: number;
        producto_id: number;
        tipo: TipoMovimiento;
        cantidad: number;
        cantidad_corregida: number | null;
        revertido_por_id: number | null;
      }
    | undefined;
  if (!fila) throw new ErrorNoEncontrado('movimiento');
  if (fila.tipo !== 'ingreso') return null;
  return {
    id: fila.id,
    productoId: fila.producto_id,
    cantidadOriginal: fila.cantidad,
    cantidadVigente: fila.cantidad_corregida ?? fila.cantidad,
    revertidoPorId: fila.revertido_por_id,
  };
}

/**
 * Revierte un ingreso manual: NO modifica ni borra el movimiento original, sino
 * que registra un movimiento nuevo de tipo `reversion` que resta la cantidad
 * vigente del ingreso (la original o, si se corrigió, la última corregida) y
 * apunta al ingreso. Las comprobaciones, el cambio de stock y el movimiento se
 * hacen en una sola transacción (todo o nada).
 *
 * - Solo se revierten movimientos de tipo `ingreso` (las ventas no).
 * - Un ingreso se revierte una sola vez (además lo impide un índice único).
 * - Si el stock actual no alcanza, lanza ErrorStockInsuficiente y no cambia nada.
 */
export function revertirIngreso(
  movimientoId: number,
  datos: DatosReversion,
  usuarioId: number,
): { producto: Producto; reversionId: number; cantidad: number } {
  const db = obtenerDb();
  const resultado = db
    .transaction(() => {
      const ingreso = leerIngreso(db, movimientoId);
      if (!ingreso) throw new ErrorReversion('NO_REVERTIBLE');
      if (ingreso.revertidoPorId !== null) throw new ErrorReversion('YA_REVERTIDO', ingreso.revertidoPorId);

      const { id } = aplicarMovimiento(db, {
        productoId: ingreso.productoId,
        tipo: 'reversion',
        cantidad: ingreso.cantidadVigente,
        motivo: datos.motivo,
        usuarioId,
        movimientoRevertidoId: ingreso.id,
      });
      return { productoId: ingreso.productoId, reversionId: id, cantidad: ingreso.cantidadVigente };
    })
    .immediate();
  return {
    producto: obtenerProducto(resultado.productoId)!,
    reversionId: resultado.reversionId,
    cantidad: resultado.cantidad,
  };
}

export interface ResultadoCorreccion {
  producto: Producto;
  ajusteId: number;
  cantidadOriginal: number;
  /** Cantidad que registraba el ingreso antes de esta corrección. */
  cantidadAnterior: number;
  cantidadCorregida: number;
  /** cantidadCorregida − cantidadAnterior: lo que se sumó (o restó) al stock. */
  diferencia: number;
  stockAnterior: number;
  stockResultante: number;
}

/**
 * Corrige la cantidad registrada en un ingreso, aunque después haya habido
 * ventas. NO modifica el ingreso, las ventas ni otros movimientos: registra un
 * movimiento nuevo de tipo `ajuste` que suma o resta al stock ACTUAL la
 * diferencia entre la cantidad corregida y la que registraba el ingreso (la
 * original o, si ya se corrigió, la de la última corrección). Así una segunda
 * corrección no duplica el ajuste y cada corrección queda en el historial.
 *
 * Todo ocurre en una sola transacción `immediate` (todo o nada):
 * - Solo ingresos sin revertir.
 * - `cantidadRegistrada` debe coincidir con la cantidad vigente: si otra persona
 *   (o un doble envío) ya lo corrigió, se rechaza con CANTIDAD_DESACTUALIZADA.
 * - Si el stock resultante fuera negativo, lanza ErrorStockInsuficiente.
 */
export function corregirIngreso(movimientoId: number, datos: DatosCorreccion, usuarioId: number): ResultadoCorreccion {
  const db = obtenerDb();
  const { ingreso, movimiento } = db
    .transaction(() => {
      const ingreso = leerIngreso(db, movimientoId);
      if (!ingreso) throw new ErrorCorreccion('NO_CORREGIBLE');
      if (ingreso.revertidoPorId !== null) throw new ErrorCorreccion('YA_REVERTIDO', ingreso.cantidadVigente);
      if (datos.cantidadRegistrada !== ingreso.cantidadVigente) {
        throw new ErrorCorreccion('CANTIDAD_DESACTUALIZADA', ingreso.cantidadVigente);
      }
      if (datos.cantidadCorregida === ingreso.cantidadVigente) {
        throw new ErrorCorreccion('SIN_CAMBIO', ingreso.cantidadVigente);
      }

      const movimiento = aplicarMovimiento(db, {
        productoId: ingreso.productoId,
        tipo: 'ajuste',
        motivo: datos.motivo,
        usuarioId,
        movimientoCorregidoId: ingreso.id,
        cantidadAnterior: ingreso.cantidadVigente,
        cantidadCorregida: datos.cantidadCorregida,
      });
      return { ingreso, movimiento };
    })
    .immediate();
  return {
    producto: obtenerProducto(ingreso.productoId)!,
    ajusteId: movimiento.id,
    cantidadOriginal: ingreso.cantidadOriginal,
    cantidadAnterior: ingreso.cantidadVigente,
    cantidadCorregida: datos.cantidadCorregida,
    diferencia: datos.cantidadCorregida - ingreso.cantidadVigente,
    stockAnterior: movimiento.anterior,
    stockResultante: movimiento.resultante,
  };
}

export function esStockBajo(producto: Pick<Producto, 'stock'>, umbral = umbralStockBajo()): boolean {
  return producto.stock <= umbral;
}

/** HU009: stock de cada producto, con filtro por SKU o nombre y opción de ver solo los de stock bajo. */
export function listarInventario(busqueda = '', soloStockBajo = false): Producto[] {
  const productos = listarProductos(busqueda);
  return soloStockBajo ? productos.filter((producto) => esStockBajo(producto)) : productos;
}

interface FilaMovimiento {
  id: number;
  producto_id: number;
  sku: string;
  producto_nombre: string;
  tipo: TipoMovimiento;
  cantidad: number;
  stock_anterior: number;
  stock_resultante: number;
  motivo: string;
  usuario_nombre: string;
  venta_id: number | null;
  movimiento_revertido_id: number | null;
  revertido_por_id: number | null;
  movimiento_corregido_id: number | null;
  cantidad_anterior: number | null;
  cantidad_corregida: number | null;
  ultima_correccion: number | null;
  correcciones: number;
  stock_actual: number;
  creado_en: string;
}

/** Últimos movimientos de stock, del más reciente al más antiguo. */
export function listarMovimientos(limite = 50, busqueda = ''): MovimientoStock[] {
  // En un template literal de JS, `'\'` se convierte en `''` (el `\` escapa la
  // comilla) y SQLite recibía un ESCAPE vacío. `'\\'` llega a SQLite como `'\'`:
  // un solo carácter, el mismo que usa patronContiene(). Se usa minusculas()
  // igual que en el listado de productos, para que ambas tablas filtren igual.
  const filtro = busqueda
    ? `WHERE minusculas(p.sku) LIKE minusculas(@patron) ESCAPE '\\'
          OR minusculas(p.nombre) LIKE minusculas(@patron) ESCAPE '\\'`
    : '';
  const filas = obtenerDb()
    .prepare(
      `SELECT m.id, m.producto_id, p.sku, p.nombre AS producto_nombre, m.tipo, m.cantidad,
              m.stock_anterior, m.stock_resultante, m.motivo, u.nombre AS usuario_nombre, m.venta_id,
              m.movimiento_revertido_id, r.id AS revertido_por_id, p.stock AS stock_actual,
              m.movimiento_corregido_id, m.cantidad_anterior, m.cantidad_corregida,
              (SELECT c.cantidad_corregida FROM movimientos_stock c
                WHERE c.movimiento_corregido_id = m.id ORDER BY c.id DESC LIMIT 1) AS ultima_correccion,
              (SELECT count(*) FROM movimientos_stock c WHERE c.movimiento_corregido_id = m.id) AS correcciones,
              datetime(m.creado_en, 'localtime') AS creado_en
         FROM movimientos_stock m
         JOIN productos p ON p.id = m.producto_id
         JOIN usuarios u ON u.id = m.usuario_id
         LEFT JOIN movimientos_stock r ON r.movimiento_revertido_id = m.id
         ${filtro}
        ORDER BY m.id DESC
        LIMIT @limite`,
    )
    .all({ limite, ...(busqueda ? { patron: patronContiene(busqueda) } : {}) }) as FilaMovimiento[];
  return filas.map((fila) => ({
    id: fila.id,
    productoId: fila.producto_id,
    sku: fila.sku,
    productoNombre: fila.producto_nombre,
    tipo: fila.tipo,
    cantidad: fila.cantidad,
    stockAnterior: fila.stock_anterior,
    stockResultante: fila.stock_resultante,
    motivo: fila.motivo,
    usuarioNombre: fila.usuario_nombre,
    ventaId: fila.venta_id,
    movimientoRevertidoId: fila.movimiento_revertido_id,
    revertidoPorId: fila.revertido_por_id,
    movimientoCorregidoId: fila.movimiento_corregido_id,
    cantidadAnterior: fila.cantidad_anterior,
    cantidadCorregida: fila.cantidad_corregida,
    cantidadVigente: fila.tipo === 'ingreso' ? (fila.ultima_correccion ?? fila.cantidad) : null,
    correcciones: fila.correcciones,
    stockActualProducto: fila.stock_actual,
    creadoEn: fila.creado_en,
  }));
}
