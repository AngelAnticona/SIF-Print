import { useState, type SubmitEvent } from 'react';
import { llamarApi } from '../../lib/cliente/api.ts';
import type { ErroresCampos, Rol, Usuario } from '../../lib/tipos.ts';
import { Alerta, Campo, MensajeCampo } from './ui.tsx';

interface Props {
  roles: Rol[];
  /** Si se indica, el formulario edita ese usuario; si no, crea uno nuevo. */
  usuario?: Usuario;
  /** true cuando el administrador edita su propia cuenta. */
  esPropio?: boolean;
}

const ETIQUETAS: Record<string, string> = {
  nombre: 'Nombre',
  correo: 'Correo',
  password: 'Contraseña',
  rolId: 'Rol',
};

// HU0016 (crear cuenta) y HU0019 (asignar rol al crear o editar).
export default function FormularioUsuario({ roles, usuario, esPropio = false }: Props) {
  const editando = usuario !== undefined;
  const inicial = {
    nombre: usuario?.nombre ?? '',
    correo: usuario?.correo ?? '',
    password: '',
    rolId: usuario ? String(usuario.rolId) : '',
    activo: usuario?.activo ?? true,
  };
  const [valores, setValores] = useState(inicial);
  const [campos, setCampos] = useState<ErroresCampos>({});
  const [error, setError] = useState('');
  const [exito, setExito] = useState('');
  const [enviando, setEnviando] = useState(false);

  function cambiar(campo: keyof typeof inicial, valor: string | boolean) {
    setValores((previos) => ({ ...previos, [campo]: valor }));
  }

  async function enviar(evento: SubmitEvent) {
    evento.preventDefault();
    setEnviando(true);
    setError('');
    setExito('');
    setCampos({});

    const rolId = valores.rolId === '' ? null : Number(valores.rolId);
    const { ok, datos } = editando
      ? await llamarApi('PUT', `/api/usuarios/${usuario.id}`, { nombre: valores.nombre, rolId, activo: valores.activo })
      : await llamarApi('POST', '/api/usuarios', {
          nombre: valores.nombre,
          correo: valores.correo,
          password: valores.password,
          rolId,
        });
    setEnviando(false);

    if (ok) {
      setExito(datos.mensaje ?? 'Cambios guardados.');
      if (!editando) setValores(inicial);
      return;
    }
    setCampos(datos.campos ?? {});
    setError(datos.mensaje ?? '');
  }

  // HU0016: se señalan los campos obligatorios que faltan.
  const faltantes = Object.keys(campos)
    .filter((campo) => campos[campo]?.includes('obligatori'))
    .map((campo) => ETIQUETAS[campo] ?? campo);

  return (
    <form onSubmit={enviar} noValidate className="space-y-4">
      {exito && <Alerta tipo="exito">{exito}</Alerta>}
      {error && (
        <Alerta tipo="error">
          {error}
          {faltantes.length > 0 && <> Faltan campos obligatorios: {faltantes.join(', ')}.</>}
        </Alerta>
      )}

      <Campo
        id="nombre"
        etiqueta="Nombre completo"
        maxLength={120}
        autoComplete="off"
        value={valores.nombre}
        onChange={(e) => cambiar('nombre', e.target.value)}
        error={campos.nombre}
      />
      <Campo
        id="correo"
        etiqueta="Correo"
        type="email"
        maxLength={254}
        autoComplete="off"
        disabled={editando}
        value={valores.correo}
        onChange={(e) => cambiar('correo', e.target.value)}
        error={campos.correo}
        ayuda={editando ? 'El correo identifica la cuenta y no se puede cambiar.' : undefined}
      />
      {!editando && (
        <Campo
          id="password"
          etiqueta="Contraseña"
          type="password"
          autoComplete="new-password"
          value={valores.password}
          onChange={(e) => cambiar('password', e.target.value)}
          error={campos.password}
          ayuda="Mínimo 8 caracteres."
        />
      )}
      <div>
        <label htmlFor="rolId" className="etiqueta">
          Rol
        </label>
        <select
          id="rolId"
          name="rolId"
          className={`entrada ${campos.rolId ? 'entrada-error' : ''}`}
          disabled={esPropio}
          value={valores.rolId}
          onChange={(e) => cambiar('rolId', e.target.value)}
        >
          <option value="">Selecciona un rol…</option>
          {roles.map((rol) => (
            <option key={rol.id} value={rol.id}>
              {rol.nombre}
            </option>
          ))}
        </select>
        <MensajeCampo
          id="rolId"
          error={campos.rolId}
          ayuda={esPropio ? 'No puedes cambiar tu propio rol ni desactivar tu propia cuenta.' : 'El rol define el menú y las funciones disponibles.'}
        />
      </div>
      {editando && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-cian-oscuro"
            disabled={esPropio}
            checked={valores.activo}
            onChange={(e) => cambiar('activo', e.target.checked)}
          />
          Cuenta activa (puede iniciar sesión)
        </label>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" className="boton" disabled={enviando}>
          {enviando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear usuario'}
        </button>
        <a href="/usuarios" className="boton-secundario">
          Volver a usuarios
        </a>
      </div>
    </form>
  );
}
