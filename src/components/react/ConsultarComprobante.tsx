import { useState } from 'react';
import { llamarApi } from '../../lib/cliente/api.ts';
import type { EstadoComprobante } from '../../lib/tipos.ts';
import { Alerta } from './ui.tsx';

interface Props {
  comprobanteId: number;
  estado: EstadoComprobante;
}

/**
 * HU008: consulta en APISUNAT el estado de un comprobante pendiente o sin
 * respuesta. Para uno sin respuesta, el servidor primero consulta y solo
 * reenvía la misma solicitud (mismo número) si APISUNAT no lo tiene.
 */
export default function ConsultarComprobante({ comprobanteId, estado }: Props) {
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<{ tipo: 'exito' | 'error' | 'aviso'; texto: string } | null>(null);

  async function consultar() {
    setEnviando(true);
    setResultado(null);
    const { ok, datos } = await llamarApi<{ estado?: EstadoComprobante; accion?: string }>(
      'POST',
      `/api/comprobantes/${comprobanteId}/consulta`,
    );
    setEnviando(false);
    const texto = datos.mensaje ?? '';
    if (!ok) {
      setResultado({ tipo: 'error', texto });
      return;
    }
    const tipo = datos.accion === 'sin_cambios' ? 'aviso' : datos.estado === 'aceptado' ? 'exito' : 'aviso';
    setResultado({ tipo, texto });
    // Se recarga para ver el estado, los enlaces y el historial guardados.
    window.setTimeout(() => window.location.reload(), 2000);
  }

  return (
    <div className="space-y-3">
      {resultado && <Alerta tipo={resultado.tipo}>{resultado.texto}</Alerta>}
      <button type="button" className="boton w-full" onClick={consultar} disabled={enviando || resultado !== null}>
        {enviando ? 'Consultando…' : estado === 'pendiente' ? 'Consultar estado' : 'Confirmar estado y reintentar'}
      </button>
      {estado !== 'pendiente' && (
        <p className="text-xs text-tinta/60">
          Primero se consulta a APISUNAT. Solo si no tiene el comprobante se reenvía la misma solicitud, con el mismo número.
        </p>
      )}
    </div>
  );
}
