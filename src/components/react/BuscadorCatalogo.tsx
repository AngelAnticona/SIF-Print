import { useState } from 'react';
import type { Producto } from '../../lib/tipos.ts';
import BuscadorProductos, { FichaProducto } from './BuscadorProductos.tsx';

interface Props {
  busquedaInicial: string;
  umbralStockBajo: number;
  puedeEditar: boolean;
  puedeIngresar: boolean;
}

// Buscador del catálogo: sugerencias por SKU o nombre mientras se escribe. Al
// pulsar «Buscar» (o Enter sin elegir una sugerencia) se envía el formulario y
// el servidor muestra el listado filtrado y la coincidencia exacta de SKU (HU002).
export default function BuscadorCatalogo({ busquedaInicial, umbralStockBajo, puedeEditar, puedeIngresar }: Props) {
  const [texto, setTexto] = useState(busquedaInicial);
  const [seleccionado, setSeleccionado] = useState<Producto | null>(null);

  return (
    <div className="space-y-3">
      <form method="get" action="/productos" role="search">
        <label htmlFor="q" className="etiqueta">
          Buscar por SKU o nombre
        </label>
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <BuscadorProductos
              id="q"
              name="q"
              valor={texto}
              onCambio={(valor) => {
                setTexto(valor);
                setSeleccionado(null);
              }}
              onSeleccionar={setSeleccionado}
              placeholder="Ej.: PRD-000001 o tarjetas"
            />
          </div>
          <button type="submit" className="boton shrink-0">
            Buscar
          </button>
        </div>
      </form>
      {seleccionado && (
        <FichaProducto producto={seleccionado} umbral={umbralStockBajo}>
          {(puedeEditar || puedeIngresar) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {puedeEditar && (
                <a href={`/productos/${seleccionado.id}/editar`} className="boton-secundario py-2">
                  Editar
                </a>
              )}
              {puedeIngresar && (
                <a href={`/inventario/ingreso?producto=${seleccionado.id}`} className="boton-secundario py-2">
                  Registrar ingreso
                </a>
              )}
            </div>
          )}
        </FichaProducto>
      )}
    </div>
  );
}
