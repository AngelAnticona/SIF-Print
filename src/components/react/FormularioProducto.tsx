import { useState, type SubmitEvent } from 'react';
import { formatoPrecio, llamarApi } from '../../lib/cliente/api.ts';
import type { ErroresCampos, Producto } from '../../lib/tipos.ts';
import { Alerta, Campo, MensajeCampo } from './ui.tsx';

const VACIO = { sku: '', nombre: '', descripcion: '', precio: '', disponible: true };

// HU001: registro de productos.
export default function FormularioProducto() {
  const [valores, setValores] = useState(VACIO);
  const [campos, setCampos] = useState<ErroresCampos>({});
  const [error, setError] = useState('');
  const [registrado, setRegistrado] = useState<Producto | null>(null);
  const [enviando, setEnviando] = useState(false);

  function cambiar(campo: keyof typeof VACIO, valor: string | boolean) {
    setValores((previos) => ({ ...previos, [campo]: valor }));
  }

  async function enviar(evento: SubmitEvent) {
    evento.preventDefault();
    setEnviando(true);
    setError('');
    setCampos({});
    setRegistrado(null);

    const { ok, datos } = await llamarApi<{ producto?: Producto }>('POST', '/api/productos', valores);
    setEnviando(false);
    if (ok && datos.producto) {
      setRegistrado(datos.producto);
      setValores(VACIO);
      return;
    }
    setCampos(datos.campos ?? {});
    setError(datos.mensaje ?? '');
  }

  return (
    <form onSubmit={enviar} noValidate className="space-y-4">
      {registrado && (
        <Alerta tipo="exito">
          Producto registrado: <strong>{registrado.nombre}</strong> ({formatoPrecio(registrado.precioCentimos)}). SKU
          asignado: <strong className="font-mono">{registrado.sku}</strong>
        </Alerta>
      )}
      {error && <Alerta tipo="error">{error}</Alerta>}

      <Campo
        id="nombre"
        etiqueta="Nombre del producto"
        placeholder="Ej.: Tarjetas de presentación x 1000"
        maxLength={120}
        value={valores.nombre}
        onChange={(e) => cambiar('nombre', e.target.value)}
        error={campos.nombre}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo
          id="precio"
          etiqueta="Precio (S/)"
          inputMode="decimal"
          placeholder="0.00"
          value={valores.precio}
          onChange={(e) => cambiar('precio', e.target.value)}
          error={campos.precio}
        />
        <Campo
          id="sku"
          etiqueta="SKU"
          opcional
          className="font-mono uppercase"
          placeholder="Automático"
          maxLength={30}
          value={valores.sku}
          onChange={(e) => cambiar('sku', e.target.value)}
          error={campos.sku}
          ayuda="Déjalo vacío para que el sistema asigne uno (PRD-000001)."
        />
      </div>
      <div>
        <label htmlFor="descripcion" className="etiqueta">
          Descripción <span className="font-normal text-black/50">(opcional)</span>
        </label>
        <textarea
          id="descripcion"
          name="descripcion"
          rows={3}
          maxLength={500}
          className={`entrada ${campos.descripcion ? 'entrada-error' : ''}`}
          value={valores.descripcion}
          onChange={(e) => cambiar('descripcion', e.target.value)}
        />
        <MensajeCampo id="descripcion" error={campos.descripcion} />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-cian-oscuro"
          checked={valores.disponible}
          onChange={(e) => cambiar('disponible', e.target.checked)}
        />
        Disponible para la venta
      </label>

      <button type="submit" className="boton w-full sm:w-auto" disabled={enviando}>
        {enviando ? 'Guardando…' : 'Registrar producto'}
      </button>
    </form>
  );
}
