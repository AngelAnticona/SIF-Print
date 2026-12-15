import { useState } from 'react';
import { formatoPrecio, llamarApi } from '../../lib/cliente/api.ts';
import type { EstadoAnulacion, TipoComprobante } from '../../lib/tipos.ts';
import { Alerta, Campo, Confirmacion, DatoResumen } from './ui.tsx';

interface Props {
  comprobanteId: number;
  numero: string;
  tipo: TipoComprobante;
  clienteNombre: string;
  totalCentimos: number;
  fechaEmision: string | null;
  /** Motivo por el que APISUNAT no admite anularlo, o null si es elegible. */
  noElegible: string | null;
  /** Última anulación en curso o aceptada (no las rechazadas), si existe. */
  vigente: { estado: EstadoAnulacion; enCurso: boolean; reintentable: boolean } | null;
  plazoDias: number;
}

type Resultado = { tipo: 'exito' | 'error' | 'aviso'; texto: string };

/**
 * HU0015: anulación de un comprobante en APISUNAT (ambiente de pruebas).
 * - «Anular comprobante» pide el motivo y una confirmación antes de enviar.
 * - Si quedó sin respuesta, primero «Verificar» y recién después «Reintentar»
 *   (reenvía la misma solicitud), para no duplicarla.
 * El servidor vuelve a validar todo: permiso, elegibilidad y estado.
 */
export default function AnularComprobante(props: Props) {
  const { comprobanteId, numero, tipo, clienteNombre, totalCentimos, fechaEmision, noElegible, vigente, plazoDias } = props;
  const [dialogo, setDialogo] = useState<'cerrado' | 'anular' | 'reintentar'>('cerrado');
  const [motivo, setMotivo] = useState('ANULACIÓN DE OPERACIÓN');
  const [errorMotivo, setErrorMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  const recargar = () => window.setTimeout(() => window.location.reload(), 2500);

  function tipoSegun(estado?: string): Resultado['tipo'] {
    return estado === 'aceptada' ? 'exito' : estado === 'rechazada' ? 'error' : 'aviso';
  }

  async function anular() {
    const limpio = motivo.trim();
    if (limpio.length < 3) {
      setErrorMotivo('Indica el motivo de la anulación (mínimo 3 caracteres).');
      return;
    }
    setEnviando(true);
    setResultado(null);
    const { ok, datos } = await llamarApi<{ estado?: EstadoAnulacion }>('POST', `/api/comprobantes/${comprobanteId}/anulacion`, {
      motivo: limpio,
      confirmado: true,
    });
    setEnviando(false);
    if (!ok && datos.codigo === 'DATOS_INVALIDOS') {
      setErrorMotivo(datos.campos?.motivo ?? datos.mensaje ?? '');
      return;
    }
    setDialogo('cerrado');
    setResultado({ tipo: ok ? tipoSegun(datos.estado) : 'error', texto: datos.mensaje ?? '' });
    recargar();
  }

  async function verificar() {
    setEnviando(true);
    setResultado(null);
    const { ok, datos } = await llamarApi<{ respondio?: boolean }>(
      'POST',
      `/api/comprobantes/${comprobanteId}/anulacion/verificacion`,
    );
    setEnviando(false);
    setResultado({ tipo: ok && datos.respondio ? 'aviso' : 'error', texto: datos.mensaje ?? '' });
    recargar();
  }

  async function reintentar() {
    setEnviando(true);
    setResultado(null);
    const { ok, datos } = await llamarApi<{ estado?: EstadoAnulacion }>(
      'POST',
      `/api/comprobantes/${comprobanteId}/anulacion/reintento`,
      { confirmado: true },
    );
    setEnviando(false);
    setDialogo('cerrado');
    setResultado({ tipo: ok ? tipoSegun(datos.estado) : 'error', texto: datos.mensaje ?? '' });
    recargar();
  }

  const resumen = (
    <dl className="rounded-lg border border-tinta/10 bg-papel/50 px-4 py-2">
      <DatoResumen etiqueta="Comprobante">
        <span className="font-mono">{numero}</span>
      </DatoResumen>
      <DatoResumen etiqueta="Cliente">{clienteNombre}</DatoResumen>
      <DatoResumen etiqueta="Emisión">{fechaEmision ?? '—'}</DatoResumen>
      <DatoResumen etiqueta="Total">{formatoPrecio(totalCentimos)}</DatoResumen>
      <DatoResumen etiqueta="Mecanismo">
        {tipo === 'factura' ? 'Comunicación de baja' : 'Resumen diario (anular)'}
      </DatoResumen>
    </dl>
  );

  if (vigente?.estado === 'aceptada') {
    return (
      <Alerta tipo="aviso">
        {numero} ya fue anulado (anulación aceptada por APISUNAT en pruebas). No se puede volver a anular.
      </Alerta>
    );
  }

  if (vigente) {
    return (
      <div className="space-y-3">
        {resultado && <Alerta tipo={resultado.tipo}>{resultado.texto}</Alerta>}
        {vigente.enCurso ? (
          <p className="text-sm text-tinta/70">Hay una solicitud de anulación en curso. Actualiza la página en unos segundos.</p>
        ) : (
          <>
            <button type="button" className="boton w-full" onClick={verificar} disabled={enviando || resultado !== null}>
              {enviando && dialogo === 'cerrado' ? 'Verificando…' : 'Verificar en APISUNAT'}
            </button>
            {vigente.estado !== 'pendiente' && (
              <button
                type="button"
                className="boton-secundario w-full"
                onClick={() => setDialogo('reintentar')}
                disabled={!vigente.reintentable || enviando || resultado !== null}
              >
                Reintentar anulación
              </button>
            )}
            <p className="text-xs text-tinta/60">
              {vigente.estado === 'pendiente'
                ? 'La anulación ya fue recibida por APISUNAT: no se vuelve a enviar. La verificación consulta el comprobante y guarda la respuesta.'
                : vigente.reintentable
                  ? 'Ya se verificó después del último envío. El reintento reenvía exactamente la misma solicitud.'
                  : 'Antes de reintentar, verifica el estado en APISUNAT para no duplicar la anulación.'}
            </p>
          </>
        )}
        <Confirmacion
          abierto={dialogo === 'reintentar'}
          titulo={`¿Reintentar la anulación de ${numero}?`}
          textoConfirmar="Confirmar reintento"
          textoEnviando="Enviando…"
          enviando={enviando}
          onConfirmar={reintentar}
          onCancelar={() => setDialogo('cerrado')}
        >
          <p className="text-tinta/70">
            Se reenviará a APISUNAT (ambiente de pruebas) la misma solicitud de anulación. Si APISUNAT ya la había recibido,
            rechazará el duplicado y el estado seguirá por confirmar.
          </p>
          {resumen}
        </Confirmacion>
      </div>
    );
  }

  if (noElegible) {
    return (
      <div className="space-y-2">
        <Alerta tipo="aviso">{noElegible}</Alerta>
        <p className="text-xs text-tinta/60">No se envió nada a APISUNAT.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {resultado && <Alerta tipo={resultado.tipo}>{resultado.texto}</Alerta>}
      <button
        type="button"
        className="boton-secundario w-full"
        onClick={() => {
          setErrorMotivo('');
          setDialogo('anular');
        }}
        disabled={resultado !== null}
      >
        Anular comprobante
      </button>
      <p className="text-xs text-tinta/60">
        APISUNAT permite anular hasta {plazoDias} días después de la emisión. La venta, el pago y el stock no cambian.
      </p>
      <Confirmacion
        abierto={dialogo === 'anular'}
        titulo={`¿Anular ${numero}?`}
        textoConfirmar="Confirmar anulación"
        textoEnviando="Enviando a APISUNAT…"
        enviando={enviando}
        onConfirmar={anular}
        onCancelar={() => setDialogo('cerrado')}
      >
        <Alerta tipo="aviso">
          Se enviará la anulación a APISUNAT en su <strong>ambiente de pruebas</strong>. No se informa a SUNAT y no tiene
          validez tributaria. La venta, el pago, el stock y el historial no se modifican.
        </Alerta>
        {resumen}
        <Campo
          id={`motivo-anulacion-${comprobanteId}`}
          etiqueta="Motivo de la anulación"
          maxLength={100}
          value={motivo}
          onChange={(e) => {
            setMotivo(e.target.value);
            setErrorMotivo('');
          }}
          error={errorMotivo}
          ayuda={tipo === 'factura' ? 'Se envía a APISUNAT en la comunicación de baja.' : 'Se guarda en SIF-Print (el resumen diario no lleva motivo).'}
        />
      </Confirmacion>
    </div>
  );
}
