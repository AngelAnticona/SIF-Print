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

// HU003: registro de clientes.
export default function FormularioCliente() {
  const [valores, setValores] = useState(VACIO);
  const [campos, setCampos] = useState<ErroresCampos>({});
  const [error, setError] = useState('');
  const [registrado, setRegistrado] = useState<Cliente | null>(null);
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
    setExistente(null);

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

  return (
    <form onSubmit={enviar} noValidate className="space-y-4">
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
      {error && <Alerta tipo="error">{error}</Alerta>}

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
            onChange={(e) => cambiar('tipoDocumento', e.target.value)}
          >
            <option value="DNI">DNI</option>
            <option value="RUC">RUC</option>
          </select>
          <MensajeCampo id="tipoDocumento" error={campos.tipoDocumento} />
        </div>
        <Campo
          id="numeroDocumento"
          etiqueta={`Número de ${valores.tipoDocumento}`}
          inputMode="numeric"
          className="font-mono"
          maxLength={esRuc ? 11 : 8}
          placeholder={esRuc ? '11 dígitos' : '8 dígitos'}
          value={valores.numeroDocumento}
          onChange={(e) => cambiar('numeroDocumento', e.target.value.replace(/\D/g, ''))}
          error={campos.numeroDocumento}
        />
      </div>
      <Campo
        id="nombre"
        etiqueta={esRuc ? 'Razón social' : 'Nombres y apellidos'}
        maxLength={150}
        value={valores.nombre}
        onChange={(e) => cambiar('nombre', e.target.value)}
        error={campos.nombre}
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

      <button type="submit" className="boton w-full sm:w-auto" disabled={enviando}>
        {enviando ? 'Guardando…' : 'Registrar cliente'}
      </button>
    </form>
  );
}
