import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { formatoPrecio, llamarApi } from '../../lib/cliente/api.ts';
import type { Producto } from '../../lib/tipos.ts';

// Espera tras la última tecla antes de consultar, para no enviar una petición por tecla.
const ESPERA_MS = 250;

interface Props {
  id: string;
  /** Nombre del campo cuando va dentro de un formulario que se envía (catálogo). */
  name?: string;
  valor: string;
  onCambio: (texto: string) => void;
  onSeleccionar: (producto: Producto) => void;
  placeholder?: string;
  autoFocus?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  className?: string;
  invalido?: boolean;
}

/**
 * Campo de búsqueda de productos por SKU o nombre con sugerencias mientras se
 * escribe (sin distinguir mayúsculas de minúsculas). Con el teclado: flechas
 * para recorrer, Enter para elegir y Escape para cerrar. Si no hay ninguna
 * sugerencia marcada, Enter envía el formulario que lo contiene, así se
 * conserva la búsqueda exacta por SKU.
 */
export default function BuscadorProductos({
  id,
  name,
  valor,
  onCambio,
  onSeleccionar,
  placeholder,
  autoFocus,
  inputRef,
  className = '',
  invalido,
}: Props) {
  const idLista = useId();
  const [resultados, setResultados] = useState<Producto[]>([]);
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(-1);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  // Solo se muestran las respuestas de la última consulta enviada.
  const consulta = useRef(0);
  // Tras elegir un producto, el campo muestra su SKU y no se vuelve a buscar.
  // El valor inicial (búsqueda ya enviada) tampoco abre la lista al cargar.
  const elegido = useRef<string | null>(valor.trim() || null);

  useEffect(() => {
    const texto = valor.trim();
    if (!texto || texto === elegido.current) {
      setResultados([]);
      setAbierto(false);
      setCargando(false);
      return;
    }
    setCargando(true);
    const numero = ++consulta.current;
    const temporizador = setTimeout(async () => {
      const { ok, datos } = await llamarApi<{ productos?: Producto[] }>(
        'GET',
        `/api/productos?q=${encodeURIComponent(texto)}`,
      );
      if (numero !== consulta.current) return;
      setCargando(false);
      setResultados(ok ? (datos.productos ?? []) : []);
      setError(ok ? '' : (datos.mensaje ?? ''));
      setActivo(-1);
      setAbierto(true);
    }, ESPERA_MS);
    return () => clearTimeout(temporizador);
  }, [valor]);

  function elegir(producto: Producto) {
    elegido.current = producto.sku;
    consulta.current++;
    setAbierto(false);
    setResultados([]);
    setActivo(-1);
    onCambio(producto.sku);
    onSeleccionar(producto);
  }

  function teclado(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key === 'Escape') {
      setAbierto(false);
      return;
    }
    if (!abierto || resultados.length === 0) return;
    if (evento.key === 'ArrowDown') {
      evento.preventDefault();
      setActivo((indice) => (indice + 1) % resultados.length);
    } else if (evento.key === 'ArrowUp') {
      evento.preventDefault();
      setActivo((indice) => (indice <= 0 ? resultados.length - 1 : indice - 1));
    } else if (evento.key === 'Enter' && activo >= 0) {
      evento.preventDefault();
      elegir(resultados[activo]!);
    }
  }

  const mostrarLista = abierto && valor.trim() !== '';

  return (
    <div className="relative">
      <input
        id={id}
        name={name}
        ref={inputRef}
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={mostrarLista}
        aria-controls={idLista}
        aria-activedescendant={activo >= 0 ? `${idLista}-${activo}` : undefined}
        aria-invalid={invalido ? true : undefined}
        className={`entrada ${invalido ? 'entrada-error' : ''} ${className}`}
        placeholder={placeholder}
        autoComplete="off"
        autoFocus={autoFocus}
        maxLength={100}
        value={valor}
        onChange={(e) => {
          elegido.current = null;
          onCambio(e.target.value);
        }}
        onKeyDown={teclado}
        onFocus={() => resultados.length > 0 && setAbierto(true)}
        // Se espera un instante para que el clic en una sugerencia llegue antes de cerrar.
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
      />
      {cargando && (
        <span className="pointer-events-none absolute top-1/2 right-9 -translate-y-1/2 text-xs text-tinta/45">
          Buscando…
        </span>
      )}
      {mostrarLista && (
        <ul
          id={idLista}
          role="listbox"
          aria-label="Productos coincidentes"
          className="absolute z-30 mt-1 max-h-80 w-full overflow-y-auto rounded-xl border border-tinta/10 bg-white py-1 shadow-lg"
        >
          {resultados.length === 0 ? (
            <li className="px-4 py-3 text-sm text-tinta/60" role="option" aria-selected={false} aria-disabled>
              {error || 'No se encontraron productos'}
            </li>
          ) : (
            resultados.map((producto, indice) => (
              <li
                key={producto.id}
                id={`${idLista}-${indice}`}
                role="option"
                aria-selected={indice === activo}
                className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 ${
                  indice === activo ? 'bg-cian/10' : 'hover:bg-tinta/4'
                }`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActivo(indice)}
                onClick={() => elegir(producto)}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{producto.nombre}</span>
                  <span className="block font-mono text-xs text-tinta/55">{producto.sku}</span>
                </span>
                <span className="shrink-0 text-right text-sm">
                  <span className="block font-semibold tabular-nums">{formatoPrecio(producto.precioCentimos)}</span>
                  <span className="block text-xs text-tinta/55">Stock: {producto.stock}</span>
                </span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

/** Disponibilidad con los mismos textos que el catálogo del servidor. */
export function InsigniaDisponibilidad({ producto, umbral }: { producto: Producto; umbral: number }) {
  if (!producto.disponible) return <span className="insignia bg-tinta/10 text-tinta/70">No disponible</span>;
  if (producto.stock === 0) return <span className="insignia bg-magenta/10 text-magenta-oscuro">Sin stock</span>;
  if (producto.stock <= umbral) {
    return <span className="insignia bg-amarillo/25 text-amarillo-oscuro">Stock bajo · {producto.stock} u.</span>;
  }
  return <span className="insignia bg-emerald-100 text-emerald-900">Disponible · {producto.stock} u.</span>;
}

/** Datos del producto elegido: nombre, SKU, precio final con IGV y stock. */
export function FichaProducto({
  producto,
  umbral,
  children,
}: {
  producto: Producto;
  umbral: number;
  children?: ReactNode;
}) {
  return (
    <section aria-label="Producto seleccionado" className="rounded-xl border border-cian/30 bg-cian/5 p-4">
      <p className="font-mono text-xs text-tinta/60">{producto.sku}</p>
      <p className="font-semibold break-words">{producto.nombre}</p>
      <dl className="mt-2 grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-tinta/60">Precio de venta (incluye IGV)</dt>
          <dd className="text-lg font-bold tabular-nums">{formatoPrecio(producto.precioCentimos)}</dd>
        </div>
        <div>
          <dt className="text-tinta/60">Stock disponible</dt>
          <dd className="mt-1">
            <InsigniaDisponibilidad producto={producto} umbral={umbral} />
          </dd>
        </div>
      </dl>
      {children}
    </section>
  );
}
