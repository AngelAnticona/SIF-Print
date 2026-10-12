// Piezas de interfaz compartidas por los formularios.
import type { InputHTMLAttributes, ReactNode } from 'react';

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
        {opcional && <span className="font-normal text-black/50"> (opcional)</span>}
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
      <p id={`${id}-ayuda`} className="mt-1 text-sm text-black/55">
        {ayuda}
      </p>
    );
  }
  return null;
}
