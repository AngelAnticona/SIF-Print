import { useState, type SubmitEvent } from 'react';
import { llamarApi } from '../../lib/cliente/api.ts';
import type { ErroresCampos } from '../../lib/tipos.ts';
import { Alerta, Campo } from './ui.tsx';

// HU0017: inicio de sesión.
export default function FormularioLogin() {
  const [correo, setCorreo] = useState('');
  const [password, setPassword] = useState('');
  const [campos, setCampos] = useState<ErroresCampos>({});
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: SubmitEvent) {
    evento.preventDefault();
    setEnviando(true);
    setError('');
    setCampos({});

    const { ok, datos } = await llamarApi<{ redirigir?: string }>('POST', '/api/auth/login', { correo, password });
    if (ok && datos.redirigir) {
      window.location.assign(datos.redirigir);
      return;
    }
    setEnviando(false);
    if (datos.campos) setCampos(datos.campos);
    else setError(datos.mensaje ?? '');
    setPassword('');
  }

  return (
    <form onSubmit={enviar} noValidate className="space-y-4">
      {error && <Alerta tipo="error">{error}</Alerta>}
      <Campo
        id="correo"
        etiqueta="Correo"
        type="email"
        autoComplete="username"
        value={correo}
        onChange={(e) => setCorreo(e.target.value)}
        error={campos.correo}
      />
      <Campo
        id="password"
        etiqueta="Contraseña"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={campos.password}
      />
      <button type="submit" className="boton w-full" disabled={enviando}>
        {enviando ? 'Ingresando…' : 'Iniciar sesión'}
      </button>
    </form>
  );
}
