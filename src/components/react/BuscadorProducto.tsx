import { useState, type SubmitEvent } from 'react';
import { formatoPrecio, llamarApi } from '../../lib/cliente/api.ts';
import type { Producto } from '../../lib/tipos.ts';
import { Alerta } from './ui.tsx';

// HU002: búsqueda de un producto por su SKU.
export default function BuscadorProducto() {
  const [sku, setSku] = useState('');
  const [producto, setProducto] = useState<Producto | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'aviso' | 'error'; texto: string } | null>(null);
  const [buscando, setBuscando] = useState(false);

  async function buscar(evento: SubmitEvent) {
    evento.preventDefault();
    setBuscando(true);
    setProducto(null);
    setAviso(null);

    const { ok, estado, datos } = await llamarApi<{ producto?: Producto }>(
      'GET',
      `/api/productos?sku=${encodeURIComponent(sku.trim())}`,
    );
    setBuscando(false);
    if (ok && datos.producto) {
      setProducto(datos.producto);
      return;
    }
    const texto = datos.campos?.sku ?? datos.mensaje ?? '';
    setAviso({ tipo: estado === 404 || estado === 400 ? 'aviso' : 'error', texto });
  }

  return (
    <div className="space-y-5">
      <form onSubmit={buscar} noValidate role="search">
        <label htmlFor="sku" className="etiqueta">
          SKU del producto
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="sku"
            name="sku"
            className="entrada font-mono uppercase"
            placeholder="Ej.: PRD-000001"
            autoComplete="off"
            autoFocus
            value={sku}
            onChange={(e) => setSku(e.target.value)}
          />
          <button type="submit" className="boton shrink-0" disabled={buscando}>
            {buscando ? 'Buscando…' : 'Buscar'}
          </button>
        </div>
      </form>

      {aviso && <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta>}

      {producto && (
        <section aria-label="Resultado de la búsqueda" className="rounded-xl border border-black/10 bg-papel p-5">
          <p className="font-mono text-sm text-black/60">{producto.sku}</p>
          <h2 className="mt-1 text-xl font-semibold">{producto.nombre}</h2>
          {producto.descripcion && <p className="mt-1 text-sm text-black/65">{producto.descripcion}</p>}
          <dl className="mt-4 grid grid-cols-2 gap-4">
            <div>
              <dt className="text-sm text-black/60">Precio</dt>
              <dd className="text-2xl font-bold">{formatoPrecio(producto.precioCentimos)}</dd>
            </div>
            <div>
              <dt className="text-sm text-black/60">Disponibilidad</dt>
              <dd className="mt-1">
                {producto.disponible ? (
                  <span className="insignia bg-emerald-100 text-emerald-900">Disponible</span>
                ) : (
                  <span className="insignia bg-black/10 text-black/70">No disponible</span>
                )}
              </dd>
            </div>
          </dl>
        </section>
      )}
    </div>
  );
}
