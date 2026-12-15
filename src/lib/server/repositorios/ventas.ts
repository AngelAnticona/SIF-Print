import { ErrorNoEncontrado, obtenerDb } from '../db/conexion.ts';
import { calcularResumen, importeLinea } from '../../calculos.ts';
import { aplicarMovimiento } from './inventario.ts';
import { registrarAuditoria } from './auditoria.ts';
import { formatoPrecio } from '../../cliente/api.ts';
import type {
  ErroresCampos,
  EstadoAnulacion,
  EstadoComprobante,
  HistorialDetallesAdicionales,
  LineaVenta,
  MetodoPago,
  TipoComprobante,
  TipoDocumento,
  Venta,
} from '../../tipos.ts';
import type { DatosVenta } from '../validacion.ts';

/** HU0012: catálogo de métodos de pago activos. */
export function listarMetodosPago(): MetodoPago[] {
  return obtenerDb()
    .prepare('SELECT clave, nombre FROM metodos_pago WHERE activo = 1 ORDER BY orden')
    .all() as MetodoPago[];
}

/**
 * La venta no se puede confirmar. `campos` señala los datos de la venta que
 * faltan o no son válidos; `lineas` indica, por id de producto, por qué no se
 * puede vender (sin stock suficiente, no disponible o eliminado).
 */
export class ErrorVenta extends Error {
  campos: ErroresCampos;
  lineas: Record<number, string>;
  /** Stock actual de los productos revisados, para refrescar el carrito. */
  stock: Record<number, number>;

  constructor(campos: ErroresCampos, lineas: Record<number, string>, stock: Record<number, number>) {
    super('La venta no se puede confirmar');
    this.name = 'ErrorVenta';
    this.campos = campos;
    this.lineas = lineas;
    this.stock = stock;
  }
}

interface FilaProductoVenta {
  id: number;
  sku: string;
  nombre: string;
  precio_centimos: number;
  disponible: number;
  stock: number;
}

/**
 * HU004, HU005, HU009, HU0012: confirma la venta. Todo ocurre en UNA transacción:
 * se guardan la venta y sus líneas, se descuenta el stock y se registran los
 * movimientos. Si cualquier paso falla, se revierte todo y no queda nada a medias.
 * Los precios se leen de la base de datos; los del navegador no se usan.
 */
export function registrarVenta(datos: DatosVenta, usuarioId: number): Venta {
  const db = obtenerDb();
  const buscarProducto = db.prepare(
    'SELECT id, sku, nombre, precio_centimos, disponible, stock FROM productos WHERE id = ?',
  );

  const transaccion = db.transaction((): number => {
    const campos: ErroresCampos = {};
    const lineas: Record<number, string> = {};
    const stock: Record<number, number> = {};

    const cliente = db
      .prepare('SELECT tipo_documento, numero_documento, nombre FROM clientes WHERE id = ?')
      .get(datos.clienteId) as { tipo_documento: string; numero_documento: string; nombre: string } | undefined;
    if (!cliente) campos.clienteId = 'El cliente seleccionado ya no existe. Selecciona otro.';

    const productos: { fila: FilaProductoVenta; cantidad: number }[] = [];
    for (const { productoId, cantidad } of datos.lineas) {
      const fila = buscarProducto.get(productoId) as FilaProductoVenta | undefined;
      if (!fila) {
        lineas[productoId] = 'El producto ya no existe. Quítalo de la venta.';
        continue;
      }
      stock[productoId] = fila.stock;
      if (fila.disponible !== 1) lineas[productoId] = `${fila.nombre} no está disponible para la venta.`;
      else if (cantidad > fila.stock) {
        lineas[productoId] =
          `Stock insuficiente de ${fila.nombre}: solicitaste ${cantidad} y hay ${fila.stock} disponible(s).`;
      }
      productos.push({ fila, cantidad });
    }

    if (!cliente || Object.keys(campos).length > 0 || Object.keys(lineas).length > 0) {
      throw new ErrorVenta(campos, lineas, stock);
    }

    const resumen = calcularResumen(
      productos.map(({ fila, cantidad }) => ({ precioUnitarioCentimos: fila.precio_centimos, cantidad })),
    );
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO ventas (cliente_id, usuario_id, metodo_pago, valor_venta_centimos, igv_centimos, total_centimos,
                             cliente_tipo_documento, cliente_numero_documento, cliente_nombre, detalles_adicionales)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        datos.clienteId,
        usuarioId,
        datos.metodoPago,
        resumen.valorVentaCentimos,
        resumen.igvCentimos,
        resumen.totalCentimos,
        // Copia de la identidad del cliente al momento de la venta.
        cliente.tipo_documento,
        cliente.numero_documento,
        cliente.nombre,
        datos.detallesAdicionales ?? null,
      );
    const ventaId = Number(lastInsertRowid);

    if (datos.detallesAdicionales) {
      const usuario = db.prepare('SELECT nombre FROM usuarios WHERE id = ?').get(usuarioId) as
        | { nombre: string }
        | undefined;
      db.prepare(
        `INSERT INTO venta_detalles_adicionales_historial
           (venta_id, valor_anterior, valor_nuevo, usuario_id, usuario_nombre)
         VALUES (?, NULL, ?, ?, ?)`,
      ).run(ventaId, datos.detallesAdicionales, usuarioId, usuario?.nombre ?? `Usuario ${usuarioId}`);
    }

    const insertarLinea = db.prepare(
      `INSERT INTO venta_detalles (venta_id, producto_id, sku, nombre, cantidad, precio_unitario_centimos, importe_centimos)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const detalleStock: { sku: string; cantidad: number; stockAnterior: number; stockResultante: number }[] = [];
    for (const { fila, cantidad } of productos) {
      const importe = importeLinea({ precioUnitarioCentimos: fila.precio_centimos, cantidad });
      insertarLinea.run(ventaId, fila.id, fila.sku, fila.nombre, cantidad, fila.precio_centimos, importe);
      const movimiento = aplicarMovimiento(db, {
        productoId: fila.id,
        tipo: 'venta',
        cantidad,
        motivo: `Venta N.° ${ventaId}`,
        usuarioId,
        ventaId,
      });
      detalleStock.push({ sku: fila.sku, cantidad, stockAnterior: movimiento.anterior, stockResultante: movimiento.resultante });
    }

    // HU0020: la venta y sus salidas de stock quedan en la auditoría.
    registrarAuditoria(db, {
      usuarioId,
      accion: 'venta.registrar',
      entidad: 'venta',
      entidadId: ventaId,
      descripcion:
        `Venta N.° ${ventaId} registrada · total ${formatoPrecio(resumen.totalCentimos)} · ` +
        `${cliente.tipo_documento} ${cliente.numero_documento} ${cliente.nombre} · ` +
        detalleStock.map((d) => `${d.sku} ×${d.cantidad} (stock ${d.stockAnterior} → ${d.stockResultante})`).join(', ') +
        (datos.detallesAdicionales ? ` · detalles adicionales: ${datos.detallesAdicionales}` : ''),
      detalle: {
        metodoPago: datos.metodoPago,
        totalCentimos: resumen.totalCentimos,
        igvCentimos: resumen.igvCentimos,
        detallesAdicionales: datos.detallesAdicionales,
        lineas: detalleStock,
      },
    });
    return ventaId;
  });

  // `immediate` reserva la escritura desde el inicio: dos ventas simultáneas no
  // pueden leer el mismo stock y descontarlo dos veces.
  return obtenerVenta(transaccion.immediate())!;
}

interface FilaVenta {
  id: number;
  cliente_id: number;
  cliente_nombre: string;
  tipo_documento: TipoDocumento;
  numero_documento: string;
  vendedor_nombre: string;
  metodo_pago: string;
  metodo_pago_nombre: string;
  valor_venta_centimos: number;
  igv_centimos: number;
  total_centimos: number;
  detalles_adicionales: string | null;
  creada_en: string;
}

export function obtenerVenta(id: number): Venta | null {
  const db = obtenerDb();
  const fila = db
    .prepare(
      `SELECT v.id, v.cliente_id, coalesce(v.cliente_nombre, c.nombre) AS cliente_nombre,
              coalesce(v.cliente_tipo_documento, c.tipo_documento) AS tipo_documento,
              coalesce(v.cliente_numero_documento, c.numero_documento) AS numero_documento,
              u.nombre AS vendedor_nombre, v.metodo_pago, m.nombre AS metodo_pago_nombre,
              v.valor_venta_centimos, v.igv_centimos, v.total_centimos, v.detalles_adicionales,
              datetime(v.creada_en, 'localtime') AS creada_en
         FROM ventas v
         JOIN clientes c ON c.id = v.cliente_id
         JOIN usuarios u ON u.id = v.usuario_id
         JOIN metodos_pago m ON m.clave = v.metodo_pago
        WHERE v.id = ?`,
    )
    .get(id) as FilaVenta | undefined;
  if (!fila) return null;

  const lineas = db
    .prepare(
      `SELECT producto_id AS productoId, sku, nombre, cantidad,
              precio_unitario_centimos AS precioUnitarioCentimos, importe_centimos AS importeCentimos
         FROM venta_detalles WHERE venta_id = ? ORDER BY id`,
    )
    .all(id) as LineaVenta[];

  return {
    id: fila.id,
    clienteId: fila.cliente_id,
    clienteNombre: fila.cliente_nombre,
    clienteDocumento: `${fila.tipo_documento} ${fila.numero_documento}`,
    clienteTipoDocumento: fila.tipo_documento,
    clienteNumeroDocumento: fila.numero_documento,
    vendedorNombre: fila.vendedor_nombre,
    metodoPago: fila.metodo_pago,
    metodoPagoNombre: fila.metodo_pago_nombre,
    valorVentaCentimos: fila.valor_venta_centimos,
    igvCentimos: fila.igv_centimos,
    totalCentimos: fila.total_centimos,
    detallesAdicionales: fila.detalles_adicionales,
    creadaEn: fila.creada_en,
    lineas,
  };
}

/** Historial de cambios de «Detalles Adicionales» de una venta, del más reciente al más antiguo. */
export function obtenerHistorialDetallesAdicionales(ventaId: number): HistorialDetallesAdicionales[] {
  const filas = obtenerDb()
    .prepare(
      `SELECT id, venta_id, valor_anterior, valor_nuevo, usuario_nombre,
              datetime(creado_en, 'localtime') AS creado_en
         FROM venta_detalles_adicionales_historial
        WHERE venta_id = ?
        ORDER BY id DESC`,
    )
    .all(ventaId) as {
    id: number;
    venta_id: number;
    valor_anterior: string | null;
    valor_nuevo: string | null;
    usuario_nombre: string;
    creado_en: string;
  }[];

  return filas.map((f) => ({
    id: f.id,
    ventaId: f.venta_id,
    valorAnterior: f.valor_anterior,
    valorNuevo: f.valor_nuevo,
    usuarioNombre: f.usuario_nombre,
    creadoEn: f.creado_en,
  }));
}

/**
 * Actualiza los «Detalles Adicionales» de una venta existente dejando
 * constancia en el historial propio de la venta y en la auditoría general.
 */
export function actualizarDetallesAdicionales(
  ventaId: number,
  detallesAdicionales: string | null,
  usuarioId: number,
): { venta: Venta; historial: HistorialDetallesAdicionales[]; sinCambios: boolean } {
  const db = obtenerDb();
  const transaccion = db.transaction((): boolean => {
    const actual = db.prepare('SELECT id, detalles_adicionales FROM ventas WHERE id = ?').get(ventaId) as
      | { id: number; detalles_adicionales: string | null }
      | undefined;
    if (!actual) throw new ErrorNoEncontrado('venta');

    const anterior = actual.detalles_adicionales ?? null;
    const nuevo = detallesAdicionales ?? null;
    if (anterior === nuevo) return false;

    const usuario = db.prepare('SELECT nombre FROM usuarios WHERE id = ?').get(usuarioId) as
      | { nombre: string }
      | undefined;
    const nombreUsuario = usuario?.nombre ?? `Usuario ${usuarioId}`;

    db.prepare('UPDATE ventas SET detalles_adicionales = ? WHERE id = ?').run(nuevo, ventaId);
    db.prepare(
      `INSERT INTO venta_detalles_adicionales_historial
         (venta_id, valor_anterior, valor_nuevo, usuario_id, usuario_nombre)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(ventaId, anterior, nuevo, usuarioId, nombreUsuario);

    registrarAuditoria(db, {
      usuarioId,
      accion: 'venta.detalles',
      entidad: 'venta',
      entidadId: ventaId,
      descripcion:
        `Venta N.° ${ventaId} · detalles adicionales actualizados · ` +
        `antes: ${anterior ? `«${anterior}»` : '(vacío)'} → ahora: ${nuevo ? `«${nuevo}»` : '(vacío)'}`,
      detalle: {
        ventaId,
        valorAnterior: anterior,
        valorNuevo: nuevo,
      },
    });
    return true;
  });

  const cambio = transaccion.immediate();
  return {
    venta: obtenerVenta(ventaId)!,
    historial: obtenerHistorialDetallesAdicionales(ventaId),
    sinCambios: !cambio,
  };
}

export interface VentaListada {
  id: number;
  creadaEn: string;
  clienteNombre: string;
  clienteDocumento: string;
  vendedorNombre: string;
  metodoPagoNombre: string;
  totalCentimos: number;
  /** Último comprobante enviado a APISUNAT para la venta (vigente o no), si lo hay. */
  comprobante: {
    id: number;
    tipo: TipoComprobante;
    numero: string;
    estado: EstadoComprobante;
    anulacionEstado: EstadoAnulacion | null;
  } | null;
}

export interface FiltrosVentas {
  /** Fecha local (AAAA-MM-DD) desde la que se listan, inclusive. */
  desde?: string;
  /** Fecha local (AAAA-MM-DD) hasta la que se listan, inclusive. */
  hasta?: string;
  /** Solo las ventas de este vendedor. */
  usuarioId?: number;
  limite?: number;
}

function condicionesVentas(filtros: FiltrosVentas): { where: string; parametros: Record<string, unknown> } {
  const condiciones: string[] = [];
  const parametros: Record<string, unknown> = {};
  // Fecha local del servidor (hora de Lima), la misma que se muestra en pantalla.
  if (filtros.desde) {
    condiciones.push(`date(v.creada_en, 'localtime') >= @desde`);
    parametros.desde = filtros.desde;
  }
  if (filtros.hasta) {
    condiciones.push(`date(v.creada_en, 'localtime') <= @hasta`);
    parametros.hasta = filtros.hasta;
  }
  if (filtros.usuarioId !== undefined) {
    condiciones.push('v.usuario_id = @usuarioId');
    parametros.usuarioId = filtros.usuarioId;
  }
  return { where: condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : '', parametros };
}

/** HU0013: cantidad de ventas y suma de sus totales en el periodo filtrado. */
export function totalesVentas(filtros: FiltrosVentas): { cantidad: number; totalCentimos: number } {
  const { where, parametros } = condicionesVentas(filtros);
  const fila = obtenerDb()
    .prepare(`SELECT count(*) AS cantidad, coalesce(sum(v.total_centimos), 0) AS total FROM ventas v ${where}`)
    .get(parametros) as { cantidad: number; total: number };
  return { cantidad: fila.cantidad, totalCentimos: fila.total };
}

/**
 * HU0013: ventas registradas, de la más reciente a la más antigua, con su
 * último comprobante. Se puede filtrar por fecha o rango de fechas y por vendedor.
 */
export function listarVentas(filtros: FiltrosVentas = {}): VentaListada[] {
  const { where, parametros } = condicionesVentas(filtros);
  const filas = obtenerDb()
    .prepare(
      `SELECT v.id, datetime(v.creada_en, 'localtime') AS creada_en, v.cliente_nombre,
              v.cliente_tipo_documento || ' ' || v.cliente_numero_documento AS cliente_documento,
              u.nombre AS vendedor_nombre, m.nombre AS metodo_pago_nombre, v.total_centimos,
              k.id AS comprobante_id, k.tipo, k.serie, k.correlativo, k.estado,
              (SELECT a.estado FROM comprobante_anulaciones a WHERE a.comprobante_id = k.id
                ORDER BY a.id DESC LIMIT 1) AS anulacion_estado
         FROM ventas v
         JOIN usuarios u ON u.id = v.usuario_id
         JOIN metodos_pago m ON m.clave = v.metodo_pago
         LEFT JOIN comprobantes k
                ON k.id = (SELECT max(id) FROM comprobantes WHERE venta_id = v.id AND proveedor = 'apisunat')
        ${where}
        ORDER BY v.creada_en DESC, v.id DESC
        LIMIT @limite`,
    )
    .all({ ...parametros, limite: filtros.limite ?? 100 }) as {
    id: number;
    creada_en: string;
    cliente_nombre: string;
    cliente_documento: string;
    vendedor_nombre: string;
    metodo_pago_nombre: string;
    total_centimos: number;
    comprobante_id: number | null;
    tipo: TipoComprobante;
    serie: string;
    correlativo: number;
    estado: EstadoComprobante;
    anulacion_estado: EstadoAnulacion | null;
  }[];
  return filas.map((f) => ({
    id: f.id,
    creadaEn: f.creada_en,
    clienteNombre: f.cliente_nombre,
    clienteDocumento: f.cliente_documento,
    vendedorNombre: f.vendedor_nombre,
    metodoPagoNombre: f.metodo_pago_nombre,
    totalCentimos: f.total_centimos,
    comprobante:
      f.comprobante_id === null
        ? null
        : {
            id: f.comprobante_id,
            tipo: f.tipo,
            numero: numeroComprobante(f.serie, f.correlativo),
            estado: f.estado,
            anulacionEstado: f.anulacion_estado,
          },
  }));
}

/** Número para mostrar: serie y correlativo, como lo muestra APISUNAT (p. ej. «B001-12»). */
export function numeroComprobante(serie: string, correlativo: number): string {
  return `${serie}-${correlativo}`;
}
