import { useState } from 'react';
import { llamarApi } from '../../lib/cliente/api.ts';
import type { ErroresCampos, Producto } from '../../lib/tipos.ts';
import { Alerta, Campo, Confirmacion, DatoResumen } from './ui.tsx';

interface Props {
  movimientoId: number;
  productoNombre: string;
  sku: string;
  /** Cantidad registrada originalmente en el ingreso (nunca cambia). */
  cantidadOriginal: number;
  /** Cantidad que registra hoy el ingreso: la de la última corrección o la original. */
  cantidadVigente: number;
  correcciones: number;
  fecha: string;
  /** Stock actual del producto al cargar la página. El servidor lo vuelve a comprobar. */
  stockActual: number;
}

type Estado = 'cerrado' | 'editando' | 'confirmando' | 'rechazado' | 'corregido';

const formatoUnidades = (n: number) => `${n.toLocaleString('es-PE')} u.`;
const conSigno = (n: number) => (n > 0 ? `+${formatoUnidades(n)}` : `−${formatoUnidades(-n)}`);

/**
 * Botón «Corregir ingreso»: rectifica la cantidad registrada en un ingreso
 * aunque después haya habido ventas. Paso 1: cantidad correcta y motivo.
 * Paso 2: resumen (producto, cantidades, diferencia y stock resultante) y
 * confirmación. Cancelar en cualquier paso no envía nada. El servidor no
 * modifica el ingreso ni las ventas: registra un movimiento nuevo de ajuste.
 */
export default function CorregirIngreso(props: Props) {
  const { movimientoId, productoNombre, sku, cantidadOriginal, correcciones, fecha } = props;
  const [estado, setEstado] = useState<Estado>('cerrado');
  const [cantidadTexto, setCantidadTexto] = useState('');
  const [motivo, setMotivo] = useState('');
  const [campos, setCampos] = useState<ErroresCampos>({});
  const [mensaje, setMensaje] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [stockActual, setStockActual] = useState(props.stockActual);
  const cantidadVigente = props.cantidadVigente;

  const cantidad = /^\d+$/.test(cantidadTexto.trim()) ? Number(cantidadTexto.trim()) : null;
  const diferencia = cantidad === null ? null : cantidad - cantidadVigente;
  const resultante = diferencia === null ? null : stockActual + diferencia;
  const quedariaNegativo = resultante !== null && resultante < 0;

  function abrir() {
    setCantidadTexto('');
    setMotivo('');
    setCampos({});
    setMensaje('');
    setEstado('editando');
  }

  const cerrar = () => setEstado('cerrado');
  const recargar = () => window.location.reload();

  /** Paso 1 → 2: valida en el navegador; el servidor vuelve a validar todo. */
  function revisar() {
    const errores: ErroresCampos = {};
    if (cantidad === null || cantidad <= 0) errores.cantidadCorregida = 'Indica una cantidad entera mayor que cero.';
    else if (cantidad === cantidadVigente) {
      errores.cantidadCorregida = `El ingreso ya registra ${formatoUnidades(cantidadVigente)}: no hay nada que corregir.`;
    }
    if (!motivo.trim()) errores.motivo = 'Indica el motivo de la corrección.';
    setCampos(errores);
    if (Object.keys(errores).length === 0) setEstado('confirmando');
  }

  async function confirmar() {
    if (cantidad === null || quedariaNegativo) return;
    setEnviando(true);
    setMensaje('');
    const { ok, datos } = await llamarApi<{ producto?: Producto; stockActual?: number }>(
      'POST',
      `/api/inventario/movimientos/${movimientoId}/correccion`,
      { cantidadCorregida: cantidad, cantidadRegistrada: cantidadVigente, motivo: motivo.trim() },
    );
    setEnviando(false);
    if (ok && datos.producto) {
      setStockActual(datos.producto.stock);
      setMensaje(datos.mensaje ?? 'Ingreso corregido.');
      setEstado('corregido');
      return;
    }
    setMensaje(datos.mensaje ?? '');
    if (datos.codigo === 'DATOS_INVALIDOS') {
      setCampos(datos.campos ?? {});
      setEstado('editando');
      return;
    }
    if (typeof datos.stockActual === 'number') setStockActual(datos.stockActual);
    // Stock insuficiente, ya revertido o cambiado por otra persona: hay que revisar y recargar.
    setEstado('rechazado');
  }

  if (estado === 'corregido') {
    return (
      <Confirmacion
        abierto
        titulo="Ingreso corregido"
        textoConfirmar="Ver historial actualizado"
        textoCancelar="Cerrar"
        onConfirmar={recargar}
        onCancelar={recargar}
      >
        <Alerta tipo="exito">{mensaje}</Alerta>
        <p className="text-tinta/70">
          El ingreso original y las ventas posteriores se conservan en el historial. La corrección aparece como un
          movimiento nuevo de ajuste.
        </p>
      </Confirmacion>
    );
  }

  const resumen = (
    <dl className="rounded-lg border border-tinta/10 bg-papel/50 px-4 py-2">
      <DatoResumen etiqueta="Producto">{productoNombre}</DatoResumen>
      <DatoResumen etiqueta="SKU">
        <span className="font-mono text-xs">{sku}</span>
      </DatoResumen>
      <DatoResumen etiqueta="Ingreso">
        N.° {movimientoId} · {fecha}
      </DatoResumen>
      <DatoResumen etiqueta="Cantidad original">{formatoUnidades(cantidadOriginal)}</DatoResumen>
      {correcciones > 0 && (
        <DatoResumen etiqueta={`Cantidad vigente (${correcciones === 1 ? '1 corrección' : `${correcciones} correcciones`})`}>
          {formatoUnidades(cantidadVigente)}
        </DatoResumen>
      )}
      <DatoResumen etiqueta="Cantidad corregida" destacado>
        {cantidad === null ? '—' : formatoUnidades(cantidad)}
      </DatoResumen>
      <DatoResumen etiqueta="Diferencia (ajuste)" destacado>
        {diferencia === null || diferencia === 0 ? (
          '—'
        ) : (
          <span className={diferencia > 0 ? 'text-cian-oscuro' : 'text-magenta-oscuro'}>{conSigno(diferencia)}</span>
        )}
      </DatoResumen>
      <DatoResumen etiqueta="Stock actual">{formatoUnidades(stockActual)}</DatoResumen>
      <DatoResumen etiqueta="Stock resultante" destacado>
        {resultante === null ? (
          '—'
        ) : quedariaNegativo ? (
          <span className="text-magenta">{resultante} u. (no permitido)</span>
        ) : (
          formatoUnidades(resultante)
        )}
      </DatoResumen>
    </dl>
  );

  const avisoNegativo = quedariaNegativo && (
    <Alerta tipo="aviso">
      La corrección dejaría el stock en {resultante} u. No puede aplicarse: revisa el inventario y los movimientos
      relacionados (ventas, otras correcciones o reversiones) antes de corregir.
    </Alerta>
  );

  return (
    <>
      <button type="button" className="enlace text-sm whitespace-nowrap" onClick={abrir}>
        Corregir ingreso
      </button>

      {/* Paso 1: datos de la corrección. */}
      <Confirmacion
        abierto={estado === 'editando'}
        titulo="Corregir la cantidad de este ingreso"
        textoConfirmar="Revisar corrección"
        onConfirmar={revisar}
        onCancelar={cerrar}
        bloqueado={quedariaNegativo}
      >
        {mensaje && <Alerta tipo="error">{mensaje}</Alerta>}
        <p className="text-tinta/70">
          Úsalo si el ingreso se registró con una cantidad equivocada, aunque ya haya ventas posteriores. El ingreso y
          las ventas no se modifican: se registra un ajuste por la diferencia sobre el stock actual.
        </p>
        <Campo
          id={`cantidad-correccion-${movimientoId}`}
          etiqueta="Cantidad que debió registrarse"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          value={cantidadTexto}
          onChange={(e) => setCantidadTexto(e.target.value)}
          error={campos.cantidadCorregida}
          ayuda={`Actualmente registra ${formatoUnidades(cantidadVigente)}.`}
        />
        <Campo
          id={`motivo-correccion-${movimientoId}`}
          etiqueta="Motivo de la corrección"
          maxLength={200}
          placeholder="Ej.: la guía de remisión indica 10 unidades"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          error={campos.motivo}
        />
        {resumen}
        {avisoNegativo}
      </Confirmacion>

      {/* Paso 2: confirmación (o rechazo del servidor). */}
      <Confirmacion
        abierto={estado === 'confirmando' || estado === 'rechazado'}
        titulo={estado === 'rechazado' ? 'No se pudo corregir el ingreso' : '¿Confirmar la corrección del ingreso?'}
        textoConfirmar="Confirmar corrección"
        textoEnviando="Guardando…"
        textoCancelar={estado === 'rechazado' ? 'Cerrar' : 'Volver'}
        enviando={enviando}
        bloqueado={quedariaNegativo || estado === 'rechazado'}
        onConfirmar={confirmar}
        onCancelar={estado === 'rechazado' ? recargar : () => setEstado('editando')}
      >
        {mensaje && <Alerta tipo="error">{mensaje}</Alerta>}
        {!mensaje && avisoNegativo}
        {resumen}
        <p className="text-tinta/70">
          <span className="font-medium">Motivo:</span> {motivo.trim()}
        </p>
      </Confirmacion>
    </>
  );
}
