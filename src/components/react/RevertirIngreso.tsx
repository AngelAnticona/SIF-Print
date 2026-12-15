import { useState } from 'react';
import { llamarApi } from '../../lib/cliente/api.ts';
import type { ErroresCampos, Producto } from '../../lib/tipos.ts';
import { Alerta, Campo, Confirmacion, DatoResumen } from './ui.tsx';

interface Props {
  movimientoId: number;
  productoId: number;
  productoNombre: string;
  sku: string;
  cantidad: number;
  motivoOriginal: string;
  fecha: string;
  /** Stock actual del producto al cargar la página. El servidor lo vuelve a comprobar. */
  stockActual: number;
}

type Estado = 'cerrado' | 'confirmando' | 'rechazado' | 'revertido';

const formatoUnidades = (n: number) => `${n.toLocaleString('es-PE')} u.`;

/**
 * Botón «Revertir ingreso» de un movimiento de tipo ingreso en Inventario.
 * Muestra una confirmación con el producto, el ingreso original, la cantidad
 * que se descontará y el stock resultante. No borra ni edita el ingreso:
 * el servidor registra un movimiento nuevo de reversión.
 */
export default function RevertirIngreso(props: Props) {
  const { movimientoId, productoId, productoNombre, sku, cantidad, motivoOriginal, fecha } = props;
  const [estado, setEstado] = useState<Estado>('cerrado');
  const [motivo, setMotivo] = useState('');
  const [campos, setCampos] = useState<ErroresCampos>({});
  const [mensaje, setMensaje] = useState('');
  const [stockActual, setStockActual] = useState(props.stockActual);
  const [enviando, setEnviando] = useState(false);

  const resultante = stockActual - cantidad;
  const sinStock = resultante < 0;

  function abrir() {
    setMotivo('');
    setCampos({});
    setMensaje('');
    setEstado('confirmando');
  }

  // Después de revertir o de un rechazo se recarga la página para ver el historial al día.
  const recargar = () => window.location.reload();

  async function confirmar() {
    const motivoLimpio = motivo.trim();
    if (!motivoLimpio) {
      setCampos({ motivo: 'Indica el motivo de la reversión.' });
      return;
    }
    setEnviando(true);
    setMensaje('');
    const { ok, datos } = await llamarApi<{ producto?: Producto }>(
      'POST',
      `/api/inventario/movimientos/${movimientoId}/reversion`,
      { motivo: motivoLimpio },
    );
    setEnviando(false);
    if (ok && datos.producto) {
      setStockActual(datos.producto.stock);
      setMensaje(datos.mensaje ?? 'Ingreso revertido.');
      setEstado('revertido');
      return;
    }
    setCampos(datos.campos ?? {});
    setMensaje(datos.mensaje ?? '');
    // Ya revertido, sin stock suficiente o no revertible: no tiene sentido reintentar.
    if (datos.codigo && datos.codigo !== 'DATOS_INVALIDOS') setEstado('rechazado');
  }

  if (estado === 'revertido') {
    return (
      <Confirmacion
        abierto
        titulo="Ingreso revertido"
        textoConfirmar="Registrar ingreso correcto"
        textoCancelar="Cerrar"
        onConfirmar={() => window.location.assign(`/inventario/ingreso?producto=${productoId}`)}
        onCancelar={recargar}
      >
        <Alerta tipo="exito">{mensaje}</Alerta>
        <p className="text-tinta/70">
          El ingreso original se conserva en el historial y la reversión aparece como un movimiento nuevo. Si la cantidad
          estaba equivocada, ahora puedes registrar el ingreso con la cantidad correcta.
        </p>
      </Confirmacion>
    );
  }

  return (
    <>
      <button type="button" className="enlace text-sm whitespace-nowrap" onClick={abrir}>
        Revertir ingreso
      </button>
      <Confirmacion
        abierto={estado !== 'cerrado'}
        titulo="¿Revertir este ingreso de stock?"
        textoConfirmar="Confirmar reversión"
        textoEnviando="Revirtiendo…"
        textoCancelar={estado === 'rechazado' ? 'Cerrar' : 'Cancelar'}
        enviando={enviando}
        bloqueado={sinStock || estado === 'rechazado'}
        onConfirmar={confirmar}
        onCancelar={estado === 'rechazado' ? recargar : () => setEstado('cerrado')}
      >
        {mensaje && <Alerta tipo="error">{mensaje}</Alerta>}
        {!mensaje && sinStock && (
          <Alerta tipo="aviso">
            Este ingreso no puede revertirse porque parte del stock ya no está disponible: quedan{' '}
            {formatoUnidades(stockActual)} y habría que descontar {formatoUnidades(cantidad)}. Si la cantidad del ingreso
            estaba equivocada, usa «Corregir ingreso» para registrar solo la diferencia.
          </Alerta>
        )}
        <p className="text-tinta/70">
          Anula el ingreso completo. El ingreso original no se borra: se registrará un movimiento nuevo que descuenta
          sus unidades. Para cambiar solo la cantidad, usa «Corregir ingreso».
        </p>
        <dl className="rounded-lg border border-tinta/10 bg-papel/50 px-4 py-2">
          <DatoResumen etiqueta="Producto">{productoNombre}</DatoResumen>
          <DatoResumen etiqueta="SKU">
            <span className="font-mono text-xs">{sku}</span>
          </DatoResumen>
          <DatoResumen etiqueta="Ingreso original">
            N.° {movimientoId} · {fecha}
            <span className="block text-xs font-normal text-tinta/60">{motivoOriginal}</span>
          </DatoResumen>
          <DatoResumen etiqueta="Cantidad que se descontará" destacado>
            <span className="text-magenta-oscuro">−{formatoUnidades(cantidad)}</span>
          </DatoResumen>
          <DatoResumen etiqueta="Stock actual">{formatoUnidades(stockActual)}</DatoResumen>
          <DatoResumen etiqueta="Stock resultante" destacado>
            {sinStock ? <span className="text-magenta">No disponible</span> : formatoUnidades(resultante)}
          </DatoResumen>
        </dl>
        {estado === 'confirmando' && !sinStock && (
          <Campo
            id={`motivo-reversion-${movimientoId}`}
            etiqueta="Motivo de la reversión"
            maxLength={200}
            placeholder="Ej.: cantidad registrada por error"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            error={campos.motivo}
          />
        )}
      </Confirmacion>
    </>
  );
}
