import { useState } from 'react';
import { formatoPrecio, llamarApi } from '../../lib/cliente/api.ts';
import { NOMBRE_TIPO } from '../../lib/comprobantes.ts';
import { problemaParaFactura } from '../../lib/documentos.ts';
import type { TipoComprobante, TipoDocumento } from '../../lib/tipos.ts';
import { Alerta, Confirmacion, DatoResumen } from './ui.tsx';

interface Props {
  ventaId: number;
  clienteNombre: string;
  clienteTipoDocumento: TipoDocumento;
  clienteNumeroDocumento: string;
  totalCentimos: number;
  /** Número del intento anterior (rechazado o no procesado), si lo hay. */
  anteriorNumero: string | null;
  /** Variables que faltan en el servidor (solo nombres). Vacío si la integración está configurada. */
  faltantes: string[];
}

/**
 * HU006 / HU007: botones «Boleta» y «Factura» de una venta sin comprobante
 * vigente. Pide confirmación, emite en APISUNAT (ambiente de pruebas) y abre el
 * comprobante con el estado que devolvió APISUNAT. La factura se deshabilita si
 * el cliente de la venta no tiene RUC válido; el servidor lo vuelve a comprobar.
 */
export default function GenerarComprobante(props: Props) {
  const { ventaId, clienteNombre, clienteTipoDocumento, clienteNumeroDocumento, totalCentimos, anteriorNumero, faltantes } =
    props;
  const [tipo, setTipo] = useState<TipoComprobante | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const problemaFactura = problemaParaFactura(clienteTipoDocumento, clienteNumeroDocumento);
  const configurada = faltantes.length === 0;

  async function emitir() {
    if (!tipo) return;
    setEnviando(true);
    setMensaje('');
    const { ok, datos } = await llamarApi<{ comprobante?: { id: number }; comprobanteId?: number }>(
      'POST',
      `/api/ventas/${ventaId}/comprobantes`,
      { tipo },
    );
    if (ok && datos.comprobante) {
      window.location.assign(`/comprobantes/${datos.comprobante.id}?emitido=1`);
      return;
    }
    setEnviando(false);
    setMensaje(datos.mensaje ?? 'No se pudo emitir el comprobante.');
    if (datos.codigo === 'YA_EXISTE') window.setTimeout(() => window.location.reload(), 2500);
  }

  if (!configurada) {
    return (
      <Alerta tipo="aviso">
        La emisión electrónica no está configurada en el servidor. Falta: {faltantes.join(', ')}. No se enviará ningún
        comprobante hasta completarla.
      </Alerta>
    );
  }

  return (
    <div className="space-y-3">
      {mensaje && !tipo && <Alerta tipo="error">{mensaje}</Alerta>}
      {anteriorNumero && (
        <p className="text-sm text-tinta/70">
          El intento anterior ({anteriorNumero}) no quedó emitido. La venta se conserva: puedes emitir un comprobante nuevo,
          que usará el siguiente número de la serie.
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" className="boton" onClick={() => setTipo('boleta')}>
          Boleta
        </button>
        <button
          type="button"
          className="boton-acento"
          onClick={() => setTipo('factura')}
          disabled={problemaFactura !== null}
          aria-describedby={problemaFactura ? `factura-${ventaId}` : undefined}
        >
          Factura
        </button>
      </div>
      {problemaFactura && (
        <p id={`factura-${ventaId}`} className="text-sm text-magenta-oscuro">
          No se puede emitir factura: {problemaFactura}
        </p>
      )}

      <Confirmacion
        abierto={tipo !== null}
        titulo={tipo ? `¿Emitir ${NOMBRE_TIPO[tipo].toLowerCase()}?` : ''}
        textoConfirmar="Emitir comprobante"
        textoEnviando="Enviando a APISUNAT…"
        enviando={enviando}
        onConfirmar={emitir}
        onCancelar={() => {
          setTipo(null);
          setMensaje('');
        }}
      >
        {mensaje && <Alerta tipo="error">{mensaje}</Alerta>}
        <dl className="rounded-lg border border-tinta/10 bg-papel/50 px-4 py-2">
          <DatoResumen etiqueta="Venta">N.° {ventaId}</DatoResumen>
          <DatoResumen etiqueta="Cliente">
            {clienteNombre}
            <span className="block font-mono text-xs font-normal text-tinta/60">
              {clienteTipoDocumento} {clienteNumeroDocumento}
            </span>
          </DatoResumen>
          <DatoResumen etiqueta="Total (IGV incluido)" destacado>
            {formatoPrecio(totalCentimos)}
          </DatoResumen>
        </dl>
        <p className="text-tinta/70">
          Se enviará a APISUNAT (ambiente de pruebas) con el siguiente número de la serie. Una venta solo puede tener un
          comprobante emitido.
        </p>
      </Confirmacion>
    </div>
  );
}
