// Permisos del Sprint 1, reglas de acceso por ruta y menú (HU0019).
// Las claves coinciden con la tabla `permisos` de la base de datos.

export const PERMISOS = {
  panelAdmin: 'panel.admin',
  panelVendedor: 'panel.vendedor',
  productosRegistrar: 'productos.registrar',
  productosBuscar: 'productos.buscar',
  clientesRegistrar: 'clientes.registrar',
  usuariosGestionar: 'usuarios.gestionar',
} as const;

export type Permiso = (typeof PERMISOS)[keyof typeof PERMISOS];

/** `publico`: sin sesión. `autenticado`: cualquier sesión. Otro valor: requiere ese permiso. */
export type Acceso = 'publico' | 'autenticado' | Permiso;

interface ReglaRuta {
  metodos: string[];
  patron: RegExp;
  acceso: Acceso;
}

const LECTURA = ['GET', 'HEAD'];

// Toda ruta debe figurar aquí: lo que no esté en la lista no es accesible.
const REGLAS: ReglaRuta[] = [
  { metodos: LECTURA, patron: /^\/login$/, acceso: 'publico' },
  { metodos: ['POST'], patron: /^\/api\/auth\/login$/, acceso: 'publico' },
  { metodos: ['POST'], patron: /^\/api\/auth\/logout$/, acceso: 'publico' },

  { metodos: LECTURA, patron: /^\/$/, acceso: 'autenticado' },
  { metodos: LECTURA, patron: /^\/(403|404)$/, acceso: 'autenticado' },

  { metodos: LECTURA, patron: /^\/admin$/, acceso: PERMISOS.panelAdmin },
  { metodos: LECTURA, patron: /^\/vendedor$/, acceso: PERMISOS.panelVendedor },

  // Los listados no tienen permiso propio: ve el catálogo quien ya puede consultar
  // productos, y ve los clientes quien ya puede registrarlos (ver README).
  { metodos: LECTURA, patron: /^\/productos$/, acceso: PERMISOS.productosBuscar },
  { metodos: LECTURA, patron: /^\/clientes$/, acceso: PERMISOS.clientesRegistrar },

  { metodos: LECTURA, patron: /^\/productos\/nuevo$/, acceso: PERMISOS.productosRegistrar },
  { metodos: ['POST'], patron: /^\/api\/productos$/, acceso: PERMISOS.productosRegistrar },
  { metodos: LECTURA, patron: /^\/productos\/buscar$/, acceso: PERMISOS.productosBuscar },
  { metodos: LECTURA, patron: /^\/api\/productos$/, acceso: PERMISOS.productosBuscar },

  { metodos: LECTURA, patron: /^\/clientes\/nuevo$/, acceso: PERMISOS.clientesRegistrar },
  { metodos: ['POST'], patron: /^\/api\/clientes$/, acceso: PERMISOS.clientesRegistrar },

  { metodos: LECTURA, patron: /^\/usuarios(\/nuevo|\/\d+)?$/, acceso: PERMISOS.usuariosGestionar },
  { metodos: ['POST'], patron: /^\/api\/usuarios$/, acceso: PERMISOS.usuariosGestionar },
  { metodos: ['PUT'], patron: /^\/api\/usuarios\/\d+$/, acceso: PERMISOS.usuariosGestionar },
];

/** Devuelve el acceso exigido para la ruta, o null si la ruta no está registrada. */
export function accesoRequerido(metodo: string, ruta: string): Acceso | null {
  const regla = REGLAS.find((r) => r.metodos.includes(metodo) && r.patron.test(ruta));
  return regla ? regla.acceso : null;
}

export interface OpcionMenu {
  etiqueta: string;
  descripcion: string;
  ruta: string;
  permiso: Permiso;
}

const MENU: OpcionMenu[] = [
  {
    etiqueta: 'Productos',
    descripcion: 'Consulta el listado de productos registrados.',
    ruta: '/productos',
    permiso: PERMISOS.productosBuscar,
  },
  {
    etiqueta: 'Buscar producto',
    descripcion: 'Consulta nombre, precio y disponibilidad por SKU.',
    ruta: '/productos/buscar',
    permiso: PERMISOS.productosBuscar,
  },
  {
    etiqueta: 'Registrar producto',
    descripcion: 'Agrega un producto al catálogo y asígnale un SKU.',
    ruta: '/productos/nuevo',
    permiso: PERMISOS.productosRegistrar,
  },
  {
    etiqueta: 'Clientes',
    descripcion: 'Consulta el listado de clientes registrados.',
    ruta: '/clientes',
    permiso: PERMISOS.clientesRegistrar,
  },
  {
    etiqueta: 'Registrar cliente',
    descripcion: 'Guarda los datos de un cliente con DNI o RUC.',
    ruta: '/clientes/nuevo',
    permiso: PERMISOS.clientesRegistrar,
  },
  {
    etiqueta: 'Usuarios',
    descripcion: 'Crea cuentas, asigna roles y activa o desactiva usuarios.',
    ruta: '/usuarios',
    permiso: PERMISOS.usuariosGestionar,
  },
];

/** Opciones del menú que corresponden a los permisos del usuario. */
export function menuPara(permisos: string[]): OpcionMenu[] {
  return MENU.filter((opcion) => permisos.includes(opcion.permiso));
}
