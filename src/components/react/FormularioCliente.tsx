import { useState, type SubmitEvent } from 'react';
import { llamarApi } from '../../lib/cliente/api.ts';
import type { Cliente, ErroresCampos, TipoDocumento } from '../../lib/tipos.ts';
import { Alerta, Campo, MensajeCampo } from './ui.tsx';

const VACIO = {
  tipoDocumento: 'DNI' as TipoDocumento,
  numeroDocumento: '',
  nombre: '',
  telefono: '',
  correo: '',
  direccion: '',
};

function valoresDe(cliente: Cliente): typeof VACIO {
  return {
    tipoDocumento: cliente.tipoDocumento,
    numeroDocumento: cliente.numeroDocumento,
    nombre: cliente.nombre,
    telefono: cliente.telefono ?? '',
    correo: cliente.correo ?? '',
    direccion: cliente.direccion ?? '',
  };
}

const ETIQUETAS: Record<string, string> = {
  tipoDocumento: 'Documento',
  numeroDocumento: 'Número de documento',
  nombre: 'Nombre o razón social',
};

function DatosCliente({ cliente }: { cliente: Cliente }) {
  const filas: [string, string | null][] = [
    [cliente.tipoDocumento, cliente.numeroDocumento],
    ['Nombre / razón social', cliente.nombre],
    ['Teléfono', cliente.telefono],
    ['Correo', cliente.correo],
    ['Dirección', cliente.direccion],
  ];
  return (
    <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
      {filas.map(([etiqueta, valor]) => (
        <div key={etiqueta}>
          <dt className="text-xs uppercase tracking-wide opacity-70">{etiqueta}</dt>
          <dd className="font-medium break-words">{valor ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

interface Props {
  /** Si se indica, el formulario actualiza ese cliente; si no, registra uno nuevo (HU003). */
  cliente?: Cliente;
  /**
   * Ventas registradas a nombre del cliente. Si hay al menos una, su documento y
   * su nombre no se pueden editar (el servidor también lo impide).
   */
  ventasRegistradas?: number;
}

// HU003: registro de clientes. También actualiza los datos de un cliente existente.
export default function FormularioCliente({ cliente, ventasRegistradas = 0 }: Props) {
  const editando = cliente !== undefined;
  const identidadBloqueada = editando && ventasRegistradas > 0;
  const [valores, setValores] = useState(() => (cliente ? valoresDe(cliente) : VACIO));
  const [campos, setCampos] = useState<ErroresCampos>({});
  const [error, setError] = useState('');
  const [registrado, setRegistrado] = useState<Cliente | null>(null);
  const [actualizado, setActualizado] = useState<Cliente | null>(null);
  const [existente, setExistente] = useState<Cliente | null>(null);
  const [enviando, setEnviando] = useState(false);

  const esRuc = valores.tipoDocumento === 'RUC';

  function cambiar(campo: keyof typeof VACIO, valor: string) {
    setValores((previos) => ({ ...previos, [campo]: valor }));
  }

  async function enviar(evento: SubmitEvent) {
    evento.preventDefault();
    setEnviando(true);
    setError('');
    setCampos({});
    setRegistrado(null);
    setActualizado(null);
    setExistente(null);

    if (editando) {
      const { ok, datos } = await llamarApi<{ cliente?: Cliente }>('PUT', `/api/clientes/${cliente.id}`, valores);
      setEnviando(false);
      if (ok && datos.cliente) {
        setActualizado(datos.cliente);
        setValores(valoresDe(datos.cliente));
      } else {
        setCampos(datos.campos ?? {});
        setError(datos.mensaje ?? '');
      }
      return;
    }

    const { ok, estado, datos } = await llamarApi<{ cliente?: Cliente }>('POST', '/api/clientes', valores);
    setEnviando(false);
    if (ok && datos.cliente) {
      setRegistrado(datos.cliente);
      setValores(VACIO);
    } else if (estado === 409 && datos.cliente) {
      setExistente(datos.cliente);
    } else {
      setCampos(datos.campos ?? {});
      setError(datos.mensaje ?? '');
    }
  }

  // Se señalan los campos obligatorios que faltan.
  const faltantes = Object.keys(campos)
    .filter((campo) => campos[campo]?.includes('obligatori'))
    .map((campo) => ETIQUETAS[campo] ?? campo);

  return (
    <form onSubmit={enviar} noValidate className="space-y-4">
      {actualizado && (
        <Alerta tipo="exito">
          Cambios guardados. Estos son los datos actuales del cliente:
          <DatosCliente cliente={actualizado} />
        </Alerta>
      )}
      {registrado && (
        <Alerta tipo="exito">
          Cliente registrado correctamente.
          <DatosCliente cliente={registrado} />
        </Alerta>
      )}
      {existente && (
        <Alerta tipo="aviso">
          <strong>
            Ya existe un cliente con el {existente.tipoDocumento} {existente.numeroDocumento}.
          </strong>{' '}
          No se creó un registro nuevo. Estos son sus datos:
          <DatosCliente cliente={existente} />
        </Alerta>
      )}
      {error && (
        <Alerta tipo="error">
          {error}
          {faltantes.length > 0 && <> Completa: {faltantes.join(', ')}.</>}
        </Alerta>
      )}

      {identidadBloqueada && (
        <Alerta tipo="aviso">
          <strong>
            Este cliente tiene {ventasRegistradas === 1 ? '1 venta registrada' : `${ventasRegistradas} ventas registradas`}.
          </strong>{' '}
          Su documento y sus nombres y apellidos (o razón social) ya no pueden modificarse, porque identifican al
          cliente en esas ventas y sus comprobantes. Puedes actualizar teléfono, correo y dirección.
        </Alerta>
      )}

      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <div>
          <label htmlFor="tipoDocumento" className="etiqueta">
            Documento
          </label>
          <select
            id="tipoDocumento"
            name="tipoDocumento"
            className={`entrada ${campos.tipoDocumento ? 'entrada-error' : ''}`}
            value={valores.tipoDocumento}
            disabled={identidadBloqueada}
            aria-describedby={identidadBloqueada ? 'tipoDocumento-bloqueado' : undefined}
            onChange={(e) => cambiar('tipoDocumento', e.target.value)}
          >
            <option value="DNI">DNI</option>
            <option value="RUC">RUC</option>
          </select>
          <MensajeCampo id="tipoDocumento" error={campos.tipoDocumento} />
          {identidadBloqueada && (
            <span id="tipoDocumento-bloqueado" className="sr-only">
              No se puede modificar: el cliente tiene ventas.
            </span>
          )}
        </div>
        <Campo
          id="numeroDocumento"
          etiqueta={`Número de ${valores.tipoDocumento}`}
          inputMode="numeric"
          className="font-mono"
          maxLength={esRuc ? 11 : 8}
          placeholder={esRuc ? '11 dígitos' : '8 dígitos'}
          value={valores.numeroDocumento}
          disabled={identidadBloqueada}
          onChange={(e) => cambiar('numeroDocumento', e.target.value.replace(/\D/g, ''))}
          error={campos.numeroDocumento}
          ayuda={identidadBloqueada ? 'No se puede modificar: el cliente tiene ventas.' : undefined}
        />
      </div>
      <Campo
        id="nombre"
        etiqueta={esRuc ? 'Razón social' : 'Nombres y apellidos'}
        maxLength={150}
        value={valores.nombre}
        disabled={identidadBloqueada}
        onChange={(e) => cambiar('nombre', e.target.value)}
        error={campos.nombre}
        ayuda={identidadBloqueada ? 'No se puede modificar: el cliente tiene ventas.' : undefined}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo
          id="telefono"
          etiqueta="Teléfono"
          opcional
          type="tel"
          maxLength={20}
          value={valores.telefono}
          onChange={(e) => cambiar('telefono', e.target.value)}
          error={campos.telefono}
        />
        <Campo
          id="correo"
          etiqueta="Correo"
          opcional
          type="email"
          maxLength={254}
          value={valores.correo}
          onChange={(e) => cambiar('correo', e.target.value)}
          error={campos.correo}
        />
      </div>
      <Campo
        id="direccion"
        etiqueta="Dirección"
        opcional
        maxLength={200}
        value={valores.direccion}
        onChange={(e) => cambiar('direccion', e.target.value)}
        error={campos.direccion}
      />

      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" className="boton" disabled={enviando}>
          {enviando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Registrar cliente'}
        </button>
        {editando && (
          <a href="/clientes" className="boton-secundario">
            Volver a clientes
          </a>
        )}
      </div>
    </form>
  );
}
