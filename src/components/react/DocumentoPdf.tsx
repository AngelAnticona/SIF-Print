import { useEffect, useRef, useState } from 'react';
import { Alerta } from './ui.tsx';

interface Props {
  comprobanteId: number;
  numero: string;
  /** Formatos de PDF que devolvió APISUNAT (p. ej. «a4», «ticket»). */
  formatos: string[];
}

const NOMBRE_FORMATO: Record<string, string> = { a4: 'A4', ticket: 'ticket' };

/**
 * HU0011: descarga o imprime el PDF REAL del comprobante. El servidor lo
 * obtiene del enlace que devolvió APISUNAT y verifica que sea un PDF; aquí
 * nunca se genera un documento. Si no se puede obtener, se informa el motivo.
 */
export default function DocumentoPdf({ comprobanteId, numero, formatos }: Props) {
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState('');
  const marco = useRef<HTMLIFrameElement | null>(null);
  const enlaceObjeto = useRef<string | null>(null);

  useEffect(
    () => () => {
      if (enlaceObjeto.current) URL.revokeObjectURL(enlaceObjeto.current);
      marco.current?.remove();
    },
    [],
  );

  async function obtener(formato: string): Promise<string | null> {
    let respuesta: Response;
    try {
      respuesta = await fetch(`/api/comprobantes/${comprobanteId}/pdf?formato=${encodeURIComponent(formato)}`, {
        credentials: 'same-origin',
      });
    } catch {
      setError('No se pudo conectar con el servidor. Inténtalo de nuevo.');
      return null;
    }
    if (respuesta.status === 401) {
      window.location.assign('/login?motivo=expirada');
      return null;
    }
    if (!respuesta.ok || respuesta.headers.get('content-type') !== 'application/pdf') {
      const datos = (await respuesta.json().catch(() => ({}))) as { mensaje?: string };
      setError(datos.mensaje ?? 'No se pudo obtener el PDF. No se puede descargar ni imprimir aún.');
      return null;
    }
    if (enlaceObjeto.current) URL.revokeObjectURL(enlaceObjeto.current);
    enlaceObjeto.current = URL.createObjectURL(await respuesta.blob());
    return enlaceObjeto.current;
  }

  async function descargar(formato: string) {
    setError('');
    setOcupado(`d-${formato}`);
    const url = await obtener(formato);
    setOcupado(null);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${numero}-${formato}.pdf`;
    document.body.append(a);
    a.click();
    a.remove();
  }

  async function imprimir(formato: string) {
    setError('');
    setOcupado(`i-${formato}`);
    const url = await obtener(formato);
    setOcupado(null);
    if (!url) return;
    marco.current?.remove();
    const iframe = document.createElement('iframe');
    iframe.title = `PDF ${numero}`;
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    iframe.src = url;
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        // Si el navegador no permite imprimir el visor incrustado, se abre el PDF para imprimirlo desde allí.
        window.open(url, '_blank', 'noopener');
      }
    };
    document.body.append(iframe);
    marco.current = iframe;
  }

  if (formatos.length === 0) {
    return (
      <Alerta tipo="aviso">
        APISUNAT todavía no ha devuelto el PDF de {numero}. No se puede descargar ni imprimir aún. Si el comprobante está
        pendiente o sin respuesta, consulta su estado para obtenerlo.
      </Alerta>
    );
  }

  return (
    <div className="space-y-2">
      {error && <Alerta tipo="error">{error}</Alerta>}
      {formatos.map((formato) => {
        const nombre = NOMBRE_FORMATO[formato] ?? formato;
        return (
          <div key={formato} className="flex gap-2">
            <button
              type="button"
              className="boton flex-1 px-3"
              onClick={() => descargar(formato)}
              disabled={ocupado !== null}
            >
              {ocupado === `d-${formato}` ? 'Descargando…' : `Descargar PDF ${nombre}`}
            </button>
            <button
              type="button"
              className="boton-secundario px-3"
              onClick={() => imprimir(formato)}
              disabled={ocupado !== null}
              aria-label={`Imprimir PDF ${nombre}`}
            >
              {ocupado === `i-${formato}` ? 'Abriendo…' : 'Imprimir'}
            </button>
          </div>
        );
      })}
      <p className="text-xs text-tinta/55">PDF generado por APISUNAT en su ambiente de pruebas: sin validez tributaria.</p>
    </div>
  );
}
