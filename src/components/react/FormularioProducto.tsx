import { useState, type ClipboardEvent, type SubmitEvent } from 'react';
import { formatoPrecio, llamarApi } from '../../lib/cliente/api.ts';
import type { ErroresCampos, Producto } from '../../lib/tipos.ts';
import { Alerta, Campo, MensajeCampo } from './ui.tsx';

interface Props {
  /** Si se indica, el formulario edita ese producto (HU0014); si no, registra uno nuevo (HU001). */
  producto?: Producto;
}

const ETIQUETAS: Record<string, string> = {
  nombre: 'Nombre del producto',
  precio: 'Precio de venta (incluye IGV)',
  descripcion: 'Descripción',
  sku: 'SKU',
};

// Mientras se escribe: solo dígitos, un separador decimal y como máximo dos decimales.
const PRECIO_PARCIAL = /^\d{0,7}(\.\d{0,2})?$/;
const AVISO_PRECIO = 'Solo se admiten números positivos con hasta dos decimales, por ejemplo 12.50.';

function valoresIniciales(producto?: Producto) {
  return {
    sku: producto?.sku ?? '',
    nombre: producto?.nombre ?? '',
    descripcion: producto?.descripcion ?? '',
    precio: producto ? (producto.precioCentimos / 100).toFixed(2) : '',
    disponible: producto?.disponible ?? true,
  };
}

// HU001: registro de productos. HU0014: actualización de sus datos.
export default function FormularioProducto({ producto }: Props) {
  const editando = producto !== undefined;
  const [valores, setValores] = useState(() => valoresIniciales(producto));
  const [campos, setCampos] = useState<ErroresCampos>({});
  const [error, setError] = useState('');
  const [avisoPrecio, setAvisoPrecio] = useState('');
  const [guardado, setGuardado] = useState<Producto | null>(null);
  const [enviando, setEnviando] = useState(false);

  function cambiar(campo: keyof ReturnType<typeof valoresIniciales>, valor: string | boolean) {
    setValores((previos) => ({ ...previos, [campo]: valor }));
  }

  // El precio rechaza letras, signos y más de dos decimales, también si se pegan.
  function cambiarPrecio(valor: string) {
    const normalizado = valor.trim().replace(',', '.');
    if (PRECIO_PARCIAL.test(normalizado)) {
      setAvisoPrecio('');
      cambiar('precio', normalizado);
    } else {
      setAvisoPrecio(AVISO_PRECIO);
    }
  }

  function pegarPrecio(evento: ClipboardEvent<HTMLInputElement>) {
    const pegado = evento.clipboardData.getData('text').trim().replace(',', '.');
    if (!PRECIO_PARCIAL.test(pegado)) {
      evento.preventDefault();
      setAvisoPrecio(`No se pegó «${pegado.slice(0, 30)}»: ${AVISO_PRECIO.toLowerCase()}`);
    }
  }

  async function enviar(evento: SubmitEvent) {
    evento.preventDefault();
    setEnviando(true);
    setError('');
    setCampos({});
    setGuardado(null);

    const { ok, datos } = editando
      ? await llamarApi<{ producto?: Producto }>('PUT', `/api/productos/${producto.id}`, {
          nombre: valores.nombre,
          descripcion: valores.descripcion,
          precio: valores.precio,
          disponible: valores.disponible,
        })
      : await llamarApi<{ producto?: Producto }>('POST', '/api/productos', valores);
    setEnviando(false);
    if (ok && datos.producto) {
      setGuardado(datos.producto);
      setValores(editando ? valoresIniciales(datos.producto) : valoresIniciales());
      return;
    }
    const errores = datos.campos ?? {};
    setCampos(errores);
    setError(datos.mensaje ?? '');
    const primero = Object.keys(errores)[0];
    if (primero) document.getElementById(primero)?.focus();
  }

  const conError = Object.keys(campos).map((campo) => ETIQUETAS[campo] ?? campo);

  return (
    <form onSubmit={enviar} noValidate className="space-y-4">
      {guardado && !editando && (
        <Alerta tipo="exito">
          Producto registrado: <strong>{guardado.nombre}</strong> ({formatoPrecio(guardado.precioCentimos)}, IGV
          incluido). SKU asignado: <strong className="font-mono">{guardado.sku}</strong>. Su stock inicial es 0: registra
          un ingreso desde «Inventario» para poder venderlo.
        </Alerta>
      )}
      {guardado && editando && (
        <Alerta tipo="exito">
          Cambios guardados en <strong>{guardado.nombre}</strong> ({formatoPrecio(guardado.precioCentimos)}, IGV
          incluido).
        </Alerta>
      )}
      {error && (
        <Alerta tipo="error">
          {error}
          {conError.length > 0 && <> Corrige: {conError.join(', ')}.</>}
        </Alerta>
      )}

      {editando && (
        <Campo
          id="sku"
          etiqueta="SKU"
          className="font-mono"
          value={valores.sku}
          readOnly
          disabled
          ayuda="El SKU identifica al producto y no se puede cambiar."
        />
      )}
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
          etiqueta="Precio de venta (incluye IGV)"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          maxLength={10}
          value={valores.precio}
          onChange={(e) => cambiarPrecio(e.target.value)}
          onPaste={pegarPrecio}
          error={campos.precio ?? (avisoPrecio || undefined)}
          ayuda="Precio final en soles que paga el cliente. No se le suma IGV."
        />
        {!editando && (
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
        )}
      </div>
      <div>
        <label htmlFor="descripcion" className="etiqueta">
          Descripción <span className="font-normal text-tinta/50">(opcional)</span>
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

      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" className="boton" disabled={enviando}>
          {enviando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Registrar producto'}
        </button>
        <a href="/productos" className="boton-secundario">
          Volver a productos
        </a>
      </div>
    </form>
  );
}
