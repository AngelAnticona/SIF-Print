import { useState, type SubmitEvent } from 'react';
import { llamarApi } from '../../lib/cliente/api.ts';
import type { HistorialDetallesAdicionales, Venta } from '../../lib/tipos.ts';
import { Alerta, MensajeCampo } from './ui.tsx';

interface Props {
  ventaId: number;
  detallesIniciales: string | null;
  historialInicial: HistorialDetallesAdicionales[];
}

export default function DetallesAdicionalesVenta({ ventaId, detallesIniciales, historialInicial }: Props) {
  const [detalles, setDetalles] = useState<string | null>(detallesIniciales);
  const [historial, setHistorial] = useState<HistorialDetallesAdicionales[]>(historialInicial);
  const [editando, setEditando] = useState(false);
  const [borrador, setBorrador] = useState(detallesIniciales ?? '');
  const [guardando, setGuardando] = useState(false);
  const [errorCampo, setErrorCampo] = useState('');
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'error' | 'aviso'; texto: string } | null>(null);

  function abrirEdicion() {
    setBorrador(detalles ?? '');
    setErrorCampo('');
    setAviso(null);
    setEditando(true);
  }

  function cancelar() {
    setEditando(false);
    setErrorCampo('');
  }

  async function guardar(evento: SubmitEvent) {
    evento.preventDefault();
    setErrorCampo('');
    setAviso(null);
    setGuardando(true);
    const { ok, datos } = await llamarApi<{
      venta?: Venta;
      historial?: HistorialDetallesAdicionales[];
      sinCambios?: boolean;
    }>('PUT', `/api/ventas/${ventaId}/detalles`, { detallesAdicionales: borrador });
    setGuardando(false);

    if (!ok) {
      setErrorCampo(datos.campos?.detallesAdicionales ?? '');
      setAviso({ tipo: 'error', texto: datos.mensaje ?? 'No se pudieron guardar los detalles adicionales.' });
      return;
    }

    if (datos.venta) setDetalles(datos.venta.detallesAdicionales);
    if (datos.historial) setHistorial(datos.historial);
    setEditando(false);
    setAviso({
      tipo: datos.sinCambios ? 'aviso' : 'exito',
      texto: datos.mensaje ?? 'Detalles adicionales actualizados.',
    });
  }

  return (
    <section className="tarjeta space-y-4" aria-labelledby="titulo-detalles-adicionales">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="titulo-detalles-adicionales" className="font-semibold">
            Detalles Adicionales
          </h2>
          <p className="text-xs text-tinta/60">
            Anotaciones del pedido (adelantos, saldo pendiente, entrega). Cada cambio queda registrado y auditado.
          </p>
        </div>
        {!editando && (
          <button type="button" className="boton-secundario px-3 py-1.5 text-xs" onClick={abrirEdicion}>
            {detalles ? 'Editar detalles' : 'Agregar detalles'}
          </button>
        )}
      </div>

      {aviso && <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta>}

      {editando ? (
        <form onSubmit={guardar} className="space-y-3" noValidate>
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor="editarDetallesAdicionales" className="etiqueta mb-0">
                Texto de detalles adicionales
              </label>
              <span className="text-xs tabular-nums text-tinta/45">{borrador.length}/1000</span>
            </div>
            <textarea
              id="editarDetallesAdicionales"
              rows={3}
              maxLength={1000}
              className={`entrada text-sm ${errorCampo ? 'entrada-error' : ''}`}
              placeholder="Ej.: Dejó S/ 50.00 de adelanto, saldo S/ 70.00 al recoger."
              value={borrador}
              onChange={(e) => setBorrador(e.target.value)}
            />
            <MensajeCampo id="editarDetallesAdicionales" error={errorCampo} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="boton" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar cambios'}
            </button>
            <button type="button" className="boton-secundario" onClick={cancelar} disabled={guardando}>
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="rounded-xl border border-tinta/10 bg-papel/45 px-4 py-3 text-sm">
          {detalles ? (
            <p className="whitespace-pre-wrap break-words text-tinta">{detalles}</p>
          ) : (
            <p className="text-tinta/55">Sin detalles adicionales registrados.</p>
          )}
        </div>
      )}

      <div className="border-t border-tinta/10 pt-3">
        <h3 className="text-xs font-semibold tracking-wide text-tinta/60 uppercase">
          Historial de modificaciones ({historial.length})
        </h3>
        {historial.length === 0 ? (
          <p className="mt-2 text-xs text-tinta/55">Todavía no hay modificaciones registradas.</p>
        ) : (
          <ul className="mt-2 space-y-2 text-xs">
            {historial.map((item) => (
              <li key={item.id} className="rounded-lg border border-tinta/10 bg-white px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-tinta/65">
                  <span className="font-medium text-tinta">{item.usuarioNombre}</span>
                  <span className="tabular-nums">{item.creadoEn}</span>
                </div>
                <div className="mt-1 space-y-1">
                  <p className="text-tinta/70">
                    <span className="font-semibold">Antes:</span>{' '}
                    <span className="whitespace-pre-wrap break-words">
                      {item.valorAnterior ?? '(vacío)'}
                    </span>
                  </p>
                  <p className="text-tinta">
                    <span className="font-semibold">Ahora:</span>{' '}
                    <span className="whitespace-pre-wrap break-words">
                      {item.valorNuevo ?? '(vacío)'}
                    </span>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
