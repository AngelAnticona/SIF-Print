// Piezas de interfaz compartidas por los formularios.
import { useEffect, useId, useRef, type InputHTMLAttributes, type ReactNode } from 'react';

const ESTILOS_ALERTA = {
  exito: 'border-emerald-600/30 bg-emerald-50 text-emerald-900',
  error: 'border-magenta/40 bg-magenta/5 text-[#8a0047]',
  aviso: 'border-amber-500/40 bg-amber-50 text-amber-900',
};

export function Alerta({ tipo, children }: { tipo: keyof typeof ESTILOS_ALERTA; children: ReactNode }) {
  return (
    <div role={tipo === 'exito' ? 'status' : 'alert'} className={`rounded-lg border px-4 py-3 text-sm ${ESTILOS_ALERTA[tipo]}`}>
      {children}
    </div>
  );
}

interface PropsCampo extends InputHTMLAttributes<HTMLInputElement> {
  id: string;
  etiqueta: string;
  error?: string;
  ayuda?: string;
  opcional?: boolean;
}

export function Campo({ id, etiqueta, error, ayuda, opcional, className = '', ...resto }: PropsCampo) {
  const descripcion = error ? `${id}-error` : ayuda ? `${id}-ayuda` : undefined;
  return (
    <div>
      <label htmlFor={id} className="etiqueta">
        {etiqueta}
        {opcional && <span className="font-normal text-tinta/50"> (opcional)</span>}
      </label>
      <input
        id={id}
        name={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={descripcion}
        className={`entrada ${error ? 'entrada-error' : ''} ${className}`}
        {...resto}
      />
      <MensajeCampo id={id} error={error} ayuda={ayuda} />
    </div>
  );
}

interface PropsConfirmacion {
  abierto: boolean;
  titulo: string;
  children: ReactNode;
  textoConfirmar: string;
  textoCancelar?: string;
  /** Texto del botón mientras se procesa la confirmación. */
  textoEnviando?: string;
  enviando?: boolean;
  /** Impide confirmar (por ejemplo, si ya se sabe que la operación no es posible). */
  bloqueado?: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}

/**
 * Cuadro de confirmación modal. Usa el elemento <dialog> nativo: mantiene el
 * foco dentro del cuadro y se cierra con Esc (equivale a «Cancelar»). Al abrir,
 * el foco va al primer control del cuadro; «Cancelar» está antes que
 * «Confirmar» para que un Enter accidental no confirme.
 */
export function Confirmacion({
  abierto,
  titulo,
  children,
  textoConfirmar,
  textoCancelar = 'Cancelar',
  textoEnviando,
  enviando = false,
  bloqueado = false,
  onConfirmar,
  onCancelar,
}: PropsConfirmacion) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const idTitulo = useId();

  useEffect(() => {
    const elemento = dialogo.current;
    if (!elemento) return;
    if (abierto && !elemento.open) elemento.showModal();
    if (!abierto && elemento.open) elemento.close();
  }, [abierto]);

  return (
    <dialog
      ref={dialogo}
      aria-labelledby={idTitulo}
      onCancel={(e) => {
        e.preventDefault();
        if (!enviando) onCancelar();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-tinta/10 bg-white p-0 text-tinta shadow-xl backdrop:bg-tinta/40"
    >
      <div className="franja-cmyk h-1" aria-hidden="true" />
      <div className="space-y-4 p-5 sm:p-6">
        <h2 id={idTitulo} className="text-lg font-semibold">
          {titulo}
        </h2>
        <div className="space-y-3 text-sm">{children}</div>
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <button type="button" className="boton-secundario" onClick={onCancelar} disabled={enviando}>
            {textoCancelar}
          </button>
          <button type="button" className="boton-acento" onClick={onConfirmar} disabled={enviando || bloqueado}>
            {enviando && textoEnviando ? textoEnviando : textoConfirmar}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** Fila «etiqueta: valor» para resumir datos dentro de una confirmación. */
export function DatoResumen({ etiqueta, children, destacado }: { etiqueta: string; children: ReactNode; destacado?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-tinta/6 py-1.5 last:border-b-0">
      <dt className="text-tinta/65">{etiqueta}</dt>
      <dd className={`text-right ${destacado ? 'text-base font-bold' : 'font-medium'}`}>{children}</dd>
    </div>
  );
}

export function MensajeCampo({ id, error, ayuda }: { id: string; error?: string; ayuda?: string }) {
  if (error) {
    return (
      <p id={`${id}-error`} className="mt-1 text-sm text-magenta">
        {error}
      </p>
    );
  }
  if (ayuda) {
    return (
      <p id={`${id}-ayuda`} className="mt-1 text-sm text-tinta/55">
        {ayuda}
      </p>
    );
  }
  return null;
}
