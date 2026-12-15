import { useMemo, useState, type SubmitEvent } from 'react';
import { llamarApi } from '../../lib/cliente/api.ts';
import type { ErroresCampos, Producto } from '../../lib/tipos.ts';
import { Alerta, Campo, Confirmacion, DatoResumen, MensajeCampo } from './ui.tsx';

type ProductoIngreso = Pick<Producto, 'id' | 'sku' | 'nombre' | 'stock'>;

interface Props {
  productos: ProductoIngreso[];
  productoInicial?: number;
}

const MOTIVO_POR_DEFECTO = 'Reposición de stock';
// Mismo límite que valida el servidor (CANTIDAD_MAXIMA en src/lib/server/configuracion.ts).
const CANTIDAD_MAXIMA = 100_000;

/** Revisa los campos antes de pedir la confirmación. El servidor vuelve a validarlos. */
function revisarCampos(producto: ProductoIngreso | undefined, cantidad: string, motivo: string): ErroresCampos {
  const errores: ErroresCampos = {};
  if (!producto) errores.productoId = 'Selecciona el producto.';
  if (!cantidad) errores.cantidad = 'La cantidad es obligatoria.';
  else if (!/^\d+$/.test(cantidad)) errores.cantidad = 'La cantidad debe ser un número entero de unidades.';
  else if (Number(cantidad) <= 0) errores.cantidad = 'La cantidad debe ser mayor que cero.';
  else if (Number(cantidad) > CANTIDAD_MAXIMA)
    errores.cantidad = `La cantidad no puede superar ${CANTIDAD_MAXIMA.toLocaleString('es-PE')} unidades.`;
  const motivoLimpio = motivo.trim();
  if (!motivoLimpio) errores.motivo = 'El motivo es obligatorio.';
  else if (motivoLimpio.length > 200) errores.motivo = 'El motivo no puede superar los 200 caracteres.';
  return errores;
}

const formatoUnidades = (n: number) => `${n.toLocaleString('es-PE')} u.`;

// Historia nueva de Sprint 2: registrar el ingreso de unidades de un producto.
export default function FormularioIngreso({ productos: iniciales, productoInicial }: Props) {
  const [productos, setProductos] = useState(iniciales);
  const [filtro, setFiltro] = useState('');
  const [productoId, setProductoId] = useState(productoInicial ? String(productoInicial) : '');
  const [cantidad, setCantidad] = useState('');
  const [motivo, setMotivo] = useState(MOTIVO_POR_DEFECTO);
  const [campos, setCampos] = useState<ErroresCampos>({});
  const [error, setError] = useState('');
  const [exito, setExito] = useState('');
  const [enviando, setEnviando] = useState(false);
  // Datos exactos que se muestran en la confirmación y que se enviarán al confirmar.
  const [pendiente, setPendiente] = useState<{ producto: ProductoIngreso; cantidad: number; motivo: string } | null>(
    null,
  );

  const visibles = useMemo(() => {
    const texto = filtro.trim().toLowerCase();
    if (!texto) return productos;
    return productos.filter(
      (p) => p.sku.toLowerCase().includes(texto) || p.nombre.toLowerCase().includes(texto) || String(p.id) === productoId,
    );
  }, [productos, filtro, productoId]);
  const seleccionado = productos.find((p) => String(p.id) === productoId);

  // Primer paso: revisar los datos y abrir la confirmación. Todavía no se guarda nada.
  function solicitarConfirmacion(evento: SubmitEvent) {
    evento.preventDefault();
    setError('');
    setExito('');
    const errores = revisarCampos(seleccionado, cantidad, motivo);
    setCampos(errores);
    if (Object.keys(errores).length > 0 || !seleccionado) return;
    setPendiente({ producto: seleccionado, cantidad: Number(cantidad), motivo: motivo.trim() });
  }

  // «Cancelar»: se cierra el aviso sin llamar al servidor; el formulario conserva lo escrito.
  function cancelar() {
    setPendiente(null);
  }

  // Segundo paso: el usuario confirmó; se registra exactamente lo que vio en el aviso.
  async function confirmar() {
    if (!pendiente) return;
    setEnviando(true);
    const { ok, datos } = await llamarApi<{ producto?: Producto }>('POST', '/api/inventario/ingresos', {
      productoId: pendiente.producto.id,
      cantidad: pendiente.cantidad,
      motivo: pendiente.motivo,
    });
    setEnviando(false);
    setPendiente(null);
    if (ok && datos.producto) {
      const actualizado = datos.producto;
      setProductos((lista) => lista.map((p) => (p.id === actualizado.id ? { ...p, stock: actualizado.stock } : p)));
      setExito(datos.mensaje ?? 'Ingreso registrado.');
      setCantidad('');
      setMotivo(MOTIVO_POR_DEFECTO);
      return;
    }
    setCampos(datos.campos ?? {});
    setError(datos.mensaje ?? '');
  }

  if (productos.length === 0) {
    return (
      <Alerta tipo="aviso">
        Todavía no hay productos registrados. <a href="/productos/nuevo" className="enlace">Registra uno</a> para
        cargar su stock.
      </Alerta>
    );
  }

  return (
    <form onSubmit={solicitarConfirmacion} noValidate className="space-y-4">
      {exito && <Alerta tipo="exito">{exito}</Alerta>}
      {error && <Alerta tipo="error">{error}</Alerta>}

      <div>
        <label htmlFor="productoId" className="etiqueta">
          Producto
        </label>
        <input
          type="search"
          className="entrada mb-2"
          placeholder="Filtrar por SKU o nombre"
          aria-label="Filtrar productos por SKU o nombre"
          autoComplete="off"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
        />
        <select
          id="productoId"
          name="productoId"
          className={`entrada ${campos.productoId ? 'entrada-error' : ''}`}
          value={productoId}
          onChange={(e) => setProductoId(e.target.value)}
          aria-invalid={campos.productoId ? true : undefined}
        >
          <option value="">Selecciona un producto…</option>
          {visibles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.sku} · {p.nombre} (stock: {p.stock})
            </option>
          ))}
        </select>
        <MensajeCampo
          id="productoId"
          error={campos.productoId}
          ayuda={seleccionado ? `Stock actual de ${seleccionado.nombre}: ${seleccionado.stock} u.` : undefined}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
        <Campo
          id="cantidad"
          etiqueta="Cantidad que ingresa"
          inputMode="numeric"
          autoComplete="off"
          placeholder="Ej.: 50"
          maxLength={6}
          value={cantidad}
          onChange={(e) => setCantidad(e.target.value.trim())}
          error={campos.cantidad}
          ayuda="Unidades enteras mayores que cero."
        />
        <Campo
          id="motivo"
          etiqueta="Motivo"
          maxLength={200}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          error={campos.motivo}
          ayuda="Ej.: compra a proveedor, reposición, carga inicial."
        />
      </div>

      {seleccionado && /^\d+$/.test(cantidad) && Number(cantidad) > 0 && (
        <p className="text-sm text-tinta/65">
          Stock después del ingreso: <strong>{seleccionado.stock + Number(cantidad)} u.</strong>
        </p>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" className="boton-acento" disabled={enviando}>
          {enviando ? 'Registrando…' : 'Registrar ingreso'}
        </button>
        <a href="/inventario" className="boton-secundario">
          Volver a inventario
        </a>
      </div>

      <Confirmacion
        abierto={pendiente !== null}
        titulo="¿Confirmas el ingreso de stock?"
        textoConfirmar="Confirmar ingreso"
        textoEnviando="Registrando…"
        enviando={enviando}
        onConfirmar={confirmar}
        onCancelar={cancelar}
      >
        {pendiente && (
          <>
            <p className="text-tinta/70">Revisa la cantidad antes de confirmar. El stock se actualizará al instante.</p>
            <dl className="rounded-lg border border-tinta/10 bg-papel/50 px-4 py-2">
              <DatoResumen etiqueta="Producto">{pendiente.producto.nombre}</DatoResumen>
              <DatoResumen etiqueta="SKU">
                <span className="font-mono text-xs">{pendiente.producto.sku}</span>
              </DatoResumen>
              <DatoResumen etiqueta="Cantidad que se agregará" destacado>
                <span className="text-cian-oscuro">+{formatoUnidades(pendiente.cantidad)}</span>
              </DatoResumen>
              <DatoResumen etiqueta="Stock actual">{formatoUnidades(pendiente.producto.stock)}</DatoResumen>
              <DatoResumen etiqueta="Stock resultante" destacado>
                {formatoUnidades(pendiente.producto.stock + pendiente.cantidad)}
              </DatoResumen>
              <DatoResumen etiqueta="Motivo">{pendiente.motivo}</DatoResumen>
            </dl>
          </>
        )}
      </Confirmacion>
    </form>
  );
}
