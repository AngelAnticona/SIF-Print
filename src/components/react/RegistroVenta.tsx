import { useMemo, useRef, useState, type SubmitEvent } from 'react';
import { calcularResumen, IGV_PORCENTAJE, importeLinea } from '../../lib/calculos.ts';
import { formatoPrecio, llamarApi } from '../../lib/cliente/api.ts';
import type { Cliente, ErroresCampos, MetodoPago, Producto, Venta } from '../../lib/tipos.ts';
import BuscadorProductos, { FichaProducto } from './BuscadorProductos.tsx';
import { Alerta, MensajeCampo } from './ui.tsx';

type ClienteVenta = Pick<Cliente, 'id' | 'nombre' | 'tipoDocumento' | 'numeroDocumento'>;

interface Props {
  clientes: ClienteVenta[];
  metodos: MetodoPago[];
  umbralStockBajo: number;
}

interface Linea {
  producto: Producto;
  /** Texto del campo; se valida como entero positivo. */
  cantidad: string;
}

const CANTIDAD_MAXIMA = 100_000;

function cantidadValida(texto: string): number | null {
  if (!/^\d+$/.test(texto)) return null;
  const cantidad = Number(texto);
  return cantidad > 0 && cantidad <= CANTIDAD_MAXIMA ? cantidad : null;
}

/** Problema de una línea que impide confirmar la venta, o null si está bien. */
function problemaLinea(linea: Linea): string | null {
  const cantidad = cantidadValida(linea.cantidad);
  if (cantidad === null) return 'Ingresa una cantidad entera mayor que cero.';
  if (!linea.producto.disponible) return 'Este producto no está disponible para la venta.';
  if (cantidad > linea.producto.stock) {
    return `Stock insuficiente: hay ${linea.producto.stock} unidad(es) disponible(s) y pediste ${cantidad}.`;
  }
  return null;
}

// HU004 (registrar venta), HU005 (total con IGV incluido) y HU0012 (método de pago).
export default function RegistroVenta({ clientes: clientesIniciales, metodos, umbralStockBajo }: Props) {
  const [lineas, setLineas] = useState<Linea[]>([]);
  // Texto del buscador: SKU o nombre. Al elegir una sugerencia contiene su SKU.
  const [sku, setSku] = useState('');
  const [seleccionado, setSeleccionado] = useState<Producto | null>(null);
  const campoCantidad = useRef<HTMLInputElement>(null);
  const [cantidadNueva, setCantidadNueva] = useState('1');
  const [avisoSku, setAvisoSku] = useState<{ tipo: 'aviso' | 'error'; texto: string } | null>(null);
  const [buscando, setBuscando] = useState(false);

  const [clientes, setClientes] = useState(clientesIniciales);
  const [filtroCliente, setFiltroCliente] = useState('');
  const [clienteId, setClienteId] = useState('');
  const [metodoPago, setMetodoPago] = useState('');
  const [detallesAdicionales, setDetallesAdicionales] = useState('');

  const [campos, setCampos] = useState<ErroresCampos>({});
  const [erroresServidor, setErroresServidor] = useState<Record<number, string>>({});
  const [faltantes, setFaltantes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [venta, setVenta] = useState<Venta | null>(null);
  const campoSku = useRef<HTMLInputElement>(null);

  // HU005: el resumen se recalcula con cada cambio. Las líneas con cantidad no
  // válida no suman hasta que se corrijan.
  const resumen = useMemo(
    () =>
      calcularResumen(
        lineas.flatMap((linea) => {
          const cantidad = cantidadValida(linea.cantidad);
          return cantidad === null ? [] : [{ precioUnitarioCentimos: linea.producto.precioCentimos, cantidad }];
        }),
      ),
    [lineas],
  );
  const hayProblemasDeStock = lineas.some((linea) => problemaLinea(linea) !== null);

  const clientesVisibles = useMemo(() => {
    const texto = filtroCliente.trim().toLowerCase();
    if (!texto) return clientes;
    return clientes.filter(
      (c) => c.nombre.toLowerCase().includes(texto) || c.numeroDocumento.includes(texto) || String(c.id) === clienteId,
    );
  }, [clientes, filtroCliente, clienteId]);

  function limpiarErrores() {
    setFaltantes([]);
    setError('');
  }

  // Criterio 1: el producto se agrega por SKU si existe y tiene stock. Se busca
  // siempre por SKU exacto (el elegido en las sugerencias o el escrito), así se
  // usan el precio y el stock actuales y las mismas validaciones.
  async function agregar(evento: SubmitEvent) {
    evento.preventDefault();
    limpiarErrores();
    setAvisoSku(null);
    const buscado = sku.trim().toUpperCase();
    if (!buscado) {
      setAvisoSku({ tipo: 'aviso', texto: 'Busca un producto por SKU o nombre y elígelo de la lista.' });
      return;
    }
    const cantidad = cantidadValida(cantidadNueva.trim());
    if (cantidad === null) {
      setAvisoSku({ tipo: 'aviso', texto: 'Ingresa una cantidad entera mayor que cero.' });
      return;
    }

    setBuscando(true);
    const { ok, datos } = await llamarApi<{ producto?: Producto }>('GET', `/api/productos?sku=${encodeURIComponent(buscado)}`);
    setBuscando(false);
    if (!ok || !datos.producto) {
      const texto = datos.campos?.sku ?? datos.mensaje ?? '';
      setAvisoSku({
        tipo: 'aviso',
        texto:
          datos.codigo === 'PRODUCTO_NO_ENCONTRADO'
            ? `${texto} Si buscas por nombre, elige el producto de la lista de sugerencias.`
            : texto,
      });
      return;
    }
    const producto = datos.producto;
    setSeleccionado(producto);
    if (!producto.disponible) {
      setAvisoSku({ tipo: 'aviso', texto: `${producto.nombre} (${producto.sku}) no está disponible para la venta.` });
      return;
    }
    if (producto.stock === 0) {
      setAvisoSku({ tipo: 'aviso', texto: `${producto.nombre} (${producto.sku}) no tiene stock disponible.` });
      return;
    }

    const existente = lineas.find((linea) => linea.producto.id === producto.id);
    const total = (existente ? (cantidadValida(existente.cantidad) ?? 0) : 0) + cantidad;
    setLineas((previas) =>
      existente
        ? previas.map((linea) => (linea.producto.id === producto.id ? { producto, cantidad: String(total) } : linea))
        : [...previas, { producto, cantidad: String(cantidad) }],
    );
    setErroresServidor((previos) => {
      const { [producto.id]: _quitado, ...resto } = previos;
      return resto;
    });
    // Criterio 3: se informa al momento si la cantidad supera el stock.
    if (total > producto.stock) {
      setAvisoSku({
        tipo: 'error',
        texto: `Stock insuficiente de ${producto.nombre}: hay ${producto.stock} unidad(es) y la venta pide ${total}. Corrige la cantidad para poder confirmar.`,
      });
    } else {
      setAvisoSku(null);
    }
    setSku('');
    setSeleccionado(null);
    setCantidadNueva('1');
    campoSku.current?.focus();
  }

  function elegirProducto(producto: Producto) {
    setSeleccionado(producto);
    setAvisoSku(null);
    // Tras elegir, el foco pasa a la cantidad: Enter agrega el producto.
    campoCantidad.current?.focus();
    campoCantidad.current?.select();
  }

  // Criterio 2: al cambiar la cantidad se actualiza el importe de la línea.
  function cambiarCantidad(productoId: number, valor: string) {
    limpiarErrores();
    setLineas((previas) =>
      previas.map((linea) => (linea.producto.id === productoId ? { ...linea, cantidad: valor.replace(/\D/g, '') } : linea)),
    );
    setErroresServidor((previos) => {
      const { [productoId]: _quitado, ...resto } = previos;
      return resto;
    });
  }

  function quitar(productoId: number) {
    limpiarErrores();
    setLineas((previas) => previas.filter((linea) => linea.producto.id !== productoId));
  }

  async function actualizarClientes() {
    const { ok, datos } = await llamarApi<{ clientes?: ClienteVenta[] }>('GET', '/api/clientes');
    if (ok && datos.clientes) setClientes(datos.clientes);
  }

  async function confirmar() {
    limpiarErrores();
    setCampos({});
    // Criterios 4 y 5 y HU0012: se informa qué falta y no se envía.
    const pendientes: string[] = [];
    if (lineas.length === 0) pendientes.push('Agrega al menos un producto a la venta.');
    if (!clienteId) pendientes.push('Selecciona el cliente.');
    if (!metodoPago) pendientes.push('Selecciona el método de pago.');
    if (hayProblemasDeStock) pendientes.push('Corrige las cantidades marcadas en el detalle de la venta.');
    if (pendientes.length > 0) {
      setFaltantes(pendientes);
      return;
    }

    setEnviando(true);
    const { ok, datos } = await llamarApi<{ venta?: Venta; lineas?: Record<number, string>; stock?: Record<number, number> }>(
      'POST',
      '/api/ventas',
      {
        clienteId: Number(clienteId),
        metodoPago,
        detallesAdicionales,
        lineas: lineas.map((linea) => ({ productoId: linea.producto.id, cantidad: Number(linea.cantidad) })),
      },
    );
    setEnviando(false);
    if (ok && datos.venta) {
      setVenta(datos.venta);
      return;
    }
    // El servidor revisa de nuevo el stock: si cambió, se actualiza el carrito.
    const stock = datos.stock ?? {};
    setLineas((previas) =>
      previas.map((linea) =>
        stock[linea.producto.id] === undefined
          ? linea
          : { ...linea, producto: { ...linea.producto, stock: stock[linea.producto.id]! } },
      ),
    );
    setErroresServidor(datos.lineas ?? {});
    setCampos(datos.campos ?? {});
    setError(datos.mensaje ?? '');
  }

  function nuevaVenta() {
    setVenta(null);
    setLineas([]);
    setClienteId('');
    setFiltroCliente('');
    setMetodoPago('');
    setDetallesAdicionales('');
    setCampos({});
    setErroresServidor({});
    limpiarErrores();
    setAvisoSku(null);
  }

  if (venta) return <VentaConfirmada venta={venta} onNueva={nuevaVenta} />;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="min-w-0 space-y-6">
        <section className="tarjeta" aria-labelledby="titulo-agregar">
          <h2 id="titulo-agregar" className="font-semibold">
            Agregar producto
          </h2>
          <form onSubmit={agregar} noValidate className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <label htmlFor="sku" className="etiqueta">
                Producto (SKU o nombre)
              </label>
              <BuscadorProductos
                id="sku"
                inputRef={campoSku}
                autoFocus
                placeholder="Ej.: PRD-000001 o tarjetas"
                valor={sku}
                onCambio={(texto) => {
                  setSku(texto);
                  setSeleccionado(null);
                }}
                onSeleccionar={elegirProducto}
              />
            </div>
            <div className="sm:w-28">
              <label htmlFor="cantidadNueva" className="etiqueta">
                Cantidad
              </label>
              <input
                id="cantidadNueva"
                ref={campoCantidad}
                className="entrada text-right tabular-nums"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                value={cantidadNueva}
                onChange={(e) => setCantidadNueva(e.target.value.replace(/\D/g, ''))}
              />
            </div>
            <button type="submit" className="boton shrink-0" disabled={buscando}>
              {buscando ? 'Buscando…' : 'Agregar'}
            </button>
          </form>
          {seleccionado && (
            <div className="mt-3">
              <FichaProducto producto={seleccionado} umbral={umbralStockBajo} />
            </div>
          )}
          {avisoSku && (
            <div className="mt-3">
              <Alerta tipo={avisoSku.tipo}>{avisoSku.texto}</Alerta>
            </div>
          )}
        </section>

        <section className="tarjeta overflow-hidden p-0 sm:p-0" aria-labelledby="titulo-detalle">
          <h2 id="titulo-detalle" className="px-5 pt-5 font-semibold sm:px-6">
            Detalle de la venta
          </h2>
          {lineas.length === 0 ? (
            <p className="px-5 py-5 text-sm text-tinta/60 sm:px-6">
              Todavía no hay productos. Búscalos por SKU o nombre para agregarlos.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-tinta/8">
              {lineas.map((linea) => {
                const problema = erroresServidor[linea.producto.id] ?? problemaLinea(linea);
                const cantidad = cantidadValida(linea.cantidad);
                const idCantidad = `cantidad-${linea.producto.id}`;
                return (
                  <li key={linea.producto.id} className={`px-5 py-4 sm:px-6 ${problema ? 'bg-magenta/4' : ''}`}>
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-xs text-tinta/55">{linea.producto.sku}</p>
                        <p className="font-semibold break-words">{linea.producto.nombre}</p>
                        <p className="text-sm text-tinta/60">
                          {formatoPrecio(linea.producto.precioCentimos)} c/u (IGV incluido) · stock:{' '}
                          {linea.producto.stock}
                        </p>
                      </div>
                      <div className="flex items-end gap-3">
                        <div>
                          <label htmlFor={idCantidad} className="mb-1 block text-xs text-tinta/60">
                            Cantidad
                          </label>
                          <input
                            id={idCantidad}
                            className={`entrada w-20 text-right tabular-nums ${problema ? 'entrada-error' : ''}`}
                            inputMode="numeric"
                            autoComplete="off"
                            maxLength={6}
                            value={linea.cantidad}
                            aria-invalid={problema ? true : undefined}
                            aria-describedby={problema ? `${idCantidad}-error` : undefined}
                            onChange={(e) => cambiarCantidad(linea.producto.id, e.target.value)}
                          />
                        </div>
                        <div className="w-28 text-right">
                          <p className="text-xs text-tinta/60">Importe</p>
                          <p className="py-2 font-semibold tabular-nums">
                            {cantidad === null
                              ? '—'
                              : formatoPrecio(importeLinea({ precioUnitarioCentimos: linea.producto.precioCentimos, cantidad }))}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="mb-1 rounded-lg px-2 py-1.5 text-sm font-medium text-magenta-oscuro hover:bg-magenta/8"
                          onClick={() => quitar(linea.producto.id)}
                          aria-label={`Quitar ${linea.producto.nombre}`}
                        >
                          Quitar
                        </button>
                      </div>
                    </div>
                    {problema && <MensajeCampo id={idCantidad} error={problema} />}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <aside className="space-y-6 lg:sticky lg:top-24 lg:self-start" aria-label="Datos y resumen de la venta">
        <section className="tarjeta space-y-4">
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor="clienteId" className="text-sm font-medium">
                Cliente
              </label>
              <span className="flex gap-3 text-xs">
                <button type="button" className="enlace" onClick={actualizarClientes}>
                  Actualizar lista
                </button>
                <a href="/clientes/nuevo" target="_blank" rel="noopener" className="enlace">
                  Nuevo cliente
                </a>
              </span>
            </div>
            <input
              type="search"
              className="entrada mb-2"
              placeholder="Filtrar por nombre, DNI o RUC"
              aria-label="Filtrar clientes por nombre, DNI o RUC"
              autoComplete="off"
              value={filtroCliente}
              onChange={(e) => setFiltroCliente(e.target.value)}
            />
            <select
              id="clienteId"
              className={`entrada ${campos.clienteId ? 'entrada-error' : ''}`}
              value={clienteId}
              onChange={(e) => {
                limpiarErrores();
                setClienteId(e.target.value);
              }}
            >
              <option value="">Selecciona un cliente…</option>
              {clientesVisibles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre} · {c.tipoDocumento} {c.numeroDocumento}
                </option>
              ))}
            </select>
            <MensajeCampo
              id="clienteId"
              error={campos.clienteId}
              ayuda={clientes.length === 0 ? 'No hay clientes registrados: registra uno y actualiza la lista.' : undefined}
            />
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-medium">Método de pago</legend>
            <div className="grid gap-2">
              {metodos.map((metodo) => (
                <label
                  key={metodo.clave}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition ${
                    metodoPago === metodo.clave ? 'border-cian-oscuro bg-cian/8 font-semibold' : 'border-tinta/15 hover:bg-tinta/4'
                  }`}
                >
                  <input
                    type="radio"
                    name="metodoPago"
                    value={metodo.clave}
                    className="size-4 accent-cian-oscuro"
                    checked={metodoPago === metodo.clave}
                    onChange={() => {
                      limpiarErrores();
                      setMetodoPago(metodo.clave);
                    }}
                  />
                  {metodo.nombre}
                </label>
              ))}
            </div>
            <MensajeCampo id="metodoPago" error={campos.metodoPago} ayuda="Solo se registra el método; no se realiza ningún cobro." />
          </fieldset>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor="detallesAdicionales" className="text-sm font-medium">
                Detalles Adicionales <span className="font-normal text-tinta/50">(opcional)</span>
              </label>
              <span className="text-xs tabular-nums text-tinta/45">{detallesAdicionales.length}/1000</span>
            </div>
            <textarea
              id="detallesAdicionales"
              rows={3}
              maxLength={1000}
              className={`entrada text-sm ${campos.detallesAdicionales ? 'entrada-error' : ''}`}
              placeholder="Ej.: Dejó S/ 50.00 de adelanto, saldo S/ 70.00 al recoger. Entrega martes 4 p. m."
              value={detallesAdicionales}
              onChange={(e) => {
                limpiarErrores();
                setDetallesAdicionales(e.target.value);
              }}
            />
            <MensajeCampo
              id="detallesAdicionales"
              error={campos.detallesAdicionales}
              ayuda="Puedes anotar adelantos, saldos pendientes o indicaciones del pedido. Se imprime en la constancia y queda auditado."
            />
          </div>
        </section>

        <section className="tarjeta" aria-labelledby="titulo-resumen" aria-live="polite">
          <h2 id="titulo-resumen" className="font-semibold">
            Resumen
          </h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-tinta/65">Valor de venta (sin IGV)</dt>
              <dd className="tabular-nums">{formatoPrecio(resumen.valorVentaCentimos)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-tinta/65">IGV incluido ({IGV_PORCENTAJE}%)</dt>
              <dd className="tabular-nums">{formatoPrecio(resumen.igvCentimos)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 border-t border-tinta/10 pt-3">
              <dt className="font-semibold">Total a pagar</dt>
              <dd className="text-2xl font-bold tabular-nums">{formatoPrecio(resumen.totalCentimos)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-xs text-tinta/55">Los precios ya incluyen IGV: el IGV se desglosa, no se suma.</p>

          {faltantes.length > 0 && (
            <div className="mt-4">
              <Alerta tipo="aviso">
                <p className="font-semibold">No se puede confirmar todavía:</p>
                <ul className="mt-1 list-disc pl-5">
                  {faltantes.map((texto) => (
                    <li key={texto}>{texto}</li>
                  ))}
                </ul>
              </Alerta>
            </div>
          )}
          {error && (
            <div className="mt-4">
              <Alerta tipo="error">{error}</Alerta>
            </div>
          )}
          {hayProblemasDeStock && faltantes.length === 0 && (
            <p className="mt-4 text-sm text-magenta-oscuro" role="alert">
              Hay productos con cantidad no válida o sin stock suficiente. Corrígelos para confirmar.
            </p>
          )}

          <button
            type="button"
            className="boton-acento mt-4 w-full py-3 text-base"
            disabled={enviando || hayProblemasDeStock}
            onClick={confirmar}
          >
            {enviando ? 'Confirmando…' : 'Confirmar venta'}
          </button>
        </section>
      </aside>
    </div>
  );
}

function VentaConfirmada({ venta, onNueva }: { venta: Venta; onNueva: () => void }) {
  return (
    <section className="tarjeta mx-auto max-w-2xl border-t-4 border-t-cian" aria-labelledby="titulo-venta">
      <div role="status">
        <p className="text-sm font-semibold text-cian-oscuro">Venta confirmada</p>
        <h2 id="titulo-venta" className="text-2xl font-bold">
          Venta N.° {venta.id}
        </h2>
        <p className="text-sm text-tinta/60">{venta.creadaEn}</p>
      </div>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-tinta/60">Cliente</dt>
          <dd className="font-medium break-words">
            {venta.clienteNombre}
            <span className="block font-mono text-xs text-tinta/55">{venta.clienteDocumento}</span>
          </dd>
        </div>
        <div>
          <dt className="text-tinta/60">Vendedor</dt>
          <dd className="font-medium">{venta.vendedorNombre}</dd>
        </div>
        <div>
          <dt className="text-tinta/60">Método de pago</dt>
          <dd className="font-medium">{venta.metodoPagoNombre}</dd>
        </div>
      </dl>
      <div className="mt-5 overflow-x-auto">
        <table className="tabla min-w-[28rem]">
          <thead>
            <tr>
              <th>Producto</th>
              <th className="text-right">Cant.</th>
              <th className="text-right">P. unit.</th>
              <th className="text-right">Importe</th>
            </tr>
          </thead>
          <tbody>
            {venta.lineas.map((linea) => (
              <tr key={linea.productoId}>
                <td>
                  {linea.nombre}
                  <span className="block font-mono text-xs text-tinta/55">{linea.sku}</span>
                </td>
                <td className="text-right tabular-nums">{linea.cantidad}</td>
                <td className="text-right tabular-nums">{formatoPrecio(linea.precioUnitarioCentimos)}</td>
                <td className="text-right font-medium tabular-nums">{formatoPrecio(linea.importeCentimos)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="mt-4 ml-auto max-w-xs space-y-1.5 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-tinta/65">Valor de venta (sin IGV)</dt>
          <dd className="tabular-nums">{formatoPrecio(venta.valorVentaCentimos)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-tinta/65">IGV incluido ({IGV_PORCENTAJE}%)</dt>
          <dd className="tabular-nums">{formatoPrecio(venta.igvCentimos)}</dd>
        </div>
        <div className="flex justify-between gap-4 border-t border-tinta/10 pt-2 text-base">
          <dt className="font-semibold">Total pagado</dt>
          <dd className="font-bold tabular-nums">{formatoPrecio(venta.totalCentimos)}</dd>
        </div>
      </dl>
      {venta.detallesAdicionales && (
        <div className="mt-4 rounded-xl border border-tinta/12 bg-papel/50 px-4 py-3 text-sm">
          <p className="text-xs font-semibold tracking-wide text-tinta/60 uppercase">Detalles Adicionales</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-tinta">{venta.detallesAdicionales}</p>
        </div>
      )}
      <p className="mt-4 text-xs text-tinta/55">
        El stock de los productos ya se descontó. Si el cliente dejó un pedido o adelanto, imprime su Constancia de Pedido.
        Cuando cancele el total, emite la boleta o factura electrónica desde la venta.
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        <a href={`/ventas/${venta.id}/constancia?imprimir=1`} target="_blank" rel="noopener" className="boton-secundario">
          Imprimir Constancia de Pedido
        </a>
        <a href={`/ventas/${venta.id}`} className="boton">
          Emitir boleta o factura
        </a>
        <button type="button" className="boton-acento" onClick={onNueva}>
          Registrar otra venta
        </button>
      </div>
    </section>
  );
}
