// Permisos de la aplicación, reglas de acceso por ruta y menú (HU0019).
// Las claves coinciden con la tabla `permisos` de la base de datos.

export const PERMISOS = {
  panelAdmin: 'panel.admin',
  panelVendedor: 'panel.vendedor',
  productosRegistrar: 'productos.registrar',
  productosBuscar: 'productos.buscar',
  clientesRegistrar: 'clientes.registrar',
  usuariosGestionar: 'usuarios.gestionar',
  ventasRegistrar: 'ventas.registrar',
  productosEditar: 'productos.editar',
  inventarioConsultar: 'inventario.consultar',
  inventarioIngresar: 'inventario.ingresar',
  inventarioRevertir: 'inventario.revertir',
  inventarioCorregir: 'inventario.corregir',
  comprobantesEmitir: 'comprobantes.emitir',
  comprobantesValidar: 'comprobantes.validar',
  clientesEditar: 'clientes.editar',
  comprobantesAnular: 'comprobantes.anular',
  auditoriaConsultar: 'auditoria.consultar',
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
  // La búsqueda por SKU (HU002) ahora está dentro de «Productos»; la dirección
  // antigua se conserva y redirige al listado.
  { metodos: LECTURA, patron: /^\/productos\/buscar$/, acceso: PERMISOS.productosBuscar },
  { metodos: LECTURA, patron: /^\/api\/productos$/, acceso: PERMISOS.productosBuscar },
  { metodos: LECTURA, patron: /^\/productos\/\d+\/editar$/, acceso: PERMISOS.productosEditar },
  { metodos: ['PUT'], patron: /^\/api\/productos\/\d+$/, acceso: PERMISOS.productosEditar },

  { metodos: LECTURA, patron: /^\/clientes\/nuevo$/, acceso: PERMISOS.clientesRegistrar },
  { metodos: ['POST'], patron: /^\/api\/clientes$/, acceso: PERMISOS.clientesRegistrar },
  { metodos: LECTURA, patron: /^\/api\/clientes$/, acceso: PERMISOS.clientesRegistrar },
  { metodos: LECTURA, patron: /^\/clientes\/\d+\/editar$/, acceso: PERMISOS.clientesEditar },
  { metodos: ['PUT'], patron: /^\/api\/clientes\/\d+$/, acceso: PERMISOS.clientesEditar },

  { metodos: LECTURA, patron: /^\/usuarios(\/nuevo|\/\d+)?$/, acceso: PERMISOS.usuariosGestionar },
  { metodos: ['POST'], patron: /^\/api\/usuarios$/, acceso: PERMISOS.usuariosGestionar },
  { metodos: ['PUT'], patron: /^\/api\/usuarios\/\d+$/, acceso: PERMISOS.usuariosGestionar },

  // Sprint 2: ventas e inventario.
  { metodos: LECTURA, patron: /^\/ventas$/, acceso: PERMISOS.ventasRegistrar },
  // Sprint 3: ventas registradas y comprobantes electrónicos con APISUNAT,
  // ambiente de pruebas (HU006, HU007, HU008). Consultar el estado lo puede
  // hacer quien emite; el detalle técnico de las respuestas solo lo ve quien
  // tiene `comprobantes.validar` (administrador).
  { metodos: LECTURA, patron: /^\/ventas\/(historial|\d+|\d+\/constancia)$/, acceso: PERMISOS.ventasRegistrar },
  { metodos: ['PUT'], patron: /^\/api\/ventas\/\d+\/detalles$/, acceso: PERMISOS.ventasRegistrar },
  { metodos: ['POST'], patron: /^\/api\/ventas\/\d+\/comprobantes$/, acceso: PERMISOS.comprobantesEmitir },
  { metodos: LECTURA, patron: /^\/comprobantes(\/\d+)?$/, acceso: PERMISOS.comprobantesEmitir },
  { metodos: ['POST'], patron: /^\/api\/comprobantes\/\d+\/consulta$/, acceso: PERMISOS.comprobantesEmitir },
  { metodos: ['POST'], patron: /^\/api\/ventas$/, acceso: PERMISOS.ventasRegistrar },
  // Sprint 4. HU0011: descargar o imprimir el PDF real que devolvió APISUNAT
  // (quien consulta comprobantes). HU0015: anular, verificar y reintentar la
  // anulación (solo administrador). HU0020: auditoría (solo administrador).
  { metodos: LECTURA, patron: /^\/api\/comprobantes\/\d+\/pdf$/, acceso: PERMISOS.comprobantesEmitir },
  { metodos: ['POST'], patron: /^\/api\/comprobantes\/\d+\/anulacion(\/verificacion|\/reintento)?$/, acceso: PERMISOS.comprobantesAnular },
  { metodos: LECTURA, patron: /^\/auditoria$/, acceso: PERMISOS.auditoriaConsultar },
  { metodos: LECTURA, patron: /^\/inventario$/, acceso: PERMISOS.inventarioConsultar },
  { metodos: LECTURA, patron: /^\/inventario\/ingreso$/, acceso: PERMISOS.inventarioIngresar },
  { metodos: ['POST'], patron: /^\/api\/inventario\/ingresos$/, acceso: PERMISOS.inventarioIngresar },
  {
    metodos: ['POST'],
    patron: /^\/api\/inventario\/movimientos\/\d+\/reversion$/,
    acceso: PERMISOS.inventarioRevertir,
  },
  {
    metodos: ['POST'],
    patron: /^\/api\/inventario\/movimientos\/\d+\/correccion$/,
    acceso: PERMISOS.inventarioCorregir,
  },
];

/** Devuelve el acceso exigido para la ruta, o null si la ruta no está registrada. */
export function accesoRequerido(metodo: string, ruta: string): Acceso | null {
  const regla = REGLAS.find((r) => r.metodos.includes(metodo) && r.patron.test(ruta));
  return regla ? regla.acceso : null;
}

export type Icono =
  | 'inicio'
  | 'ventas'
  | 'historial'
  | 'comprobantes'
  | 'productos'
  | 'clientes'
  | 'inventario'
  | 'usuarios'
  | 'auditoria';

export interface OpcionMenu {
  etiqueta: string;
  descripcion: string;
  ruta: string;
  permiso: Permiso;
  icono: Icono;
}

// Módulos de la barra lateral. Solo figuran los que existen.
const MENU: OpcionMenu[] = [
  {
    etiqueta: 'Ventas',
    descripcion: 'Registra una venta: productos por SKU, cliente y método de pago.',
    ruta: '/ventas',
    permiso: PERMISOS.ventasRegistrar,
    icono: 'ventas',
  },
  {
    etiqueta: 'Historial de ventas',
    descripcion: 'Ventas registradas por fecha o rango, con su detalle, IGV y comprobante.',
    ruta: '/ventas/historial',
    permiso: PERMISOS.ventasRegistrar,
    icono: 'historial',
  },
  {
    etiqueta: 'Comprobantes',
    descripcion: 'Boletas y facturas electrónicas de las ventas, emitidas con APISUNAT (ambiente de pruebas).',
    ruta: '/comprobantes',
    permiso: PERMISOS.comprobantesEmitir,
    icono: 'comprobantes',
  },
  {
    etiqueta: 'Productos',
    descripcion: 'Catálogo con búsqueda por SKU o nombre, precio con IGV y stock.',
    ruta: '/productos',
    permiso: PERMISOS.productosBuscar,
    icono: 'productos',
  },
  {
    etiqueta: 'Clientes',
    descripcion: 'Consulta y registra clientes con DNI o RUC.',
    ruta: '/clientes',
    permiso: PERMISOS.clientesRegistrar,
    icono: 'clientes',
  },
  {
    etiqueta: 'Inventario',
    descripcion: 'Stock de cada producto, stock bajo e ingresos de mercadería.',
    ruta: '/inventario',
    permiso: PERMISOS.inventarioConsultar,
    icono: 'inventario',
  },
  {
    etiqueta: 'Usuarios',
    descripcion: 'Crea cuentas, asigna roles y activa o desactiva usuarios.',
    ruta: '/usuarios',
    permiso: PERMISOS.usuariosGestionar,
    icono: 'usuarios',
  },
  {
    etiqueta: 'Auditoría',
    descripcion: 'Operaciones registradas por cada usuario: ventas, comprobantes, anulaciones y stock.',
    ruta: '/auditoria',
    permiso: PERMISOS.auditoriaConsultar,
    icono: 'auditoria',
  },
];

/** Opciones del menú que corresponden a los permisos del usuario. */
export function menuPara(permisos: string[]): OpcionMenu[] {
  return MENU.filter((opcion) => permisos.includes(opcion.permiso));
}

export interface AccionRapida {
  etiqueta: string;
  ruta: string;
  permiso: Permiso;
  icono: Icono;
  color: 'azul' | 'magenta' | 'amarillo';
}

// Acciones principales del panel de inicio. El ingreso de stock está en «Inventario».
const ACCIONES: AccionRapida[] = [
  { etiqueta: 'Nueva venta', ruta: '/ventas', permiso: PERMISOS.ventasRegistrar, icono: 'ventas', color: 'azul' },
  {
    etiqueta: 'Registrar producto',
    ruta: '/productos/nuevo',
    permiso: PERMISOS.productosRegistrar,
    icono: 'productos',
    color: 'magenta',
  },
  {
    etiqueta: 'Registrar cliente',
    ruta: '/clientes/nuevo',
    permiso: PERMISOS.clientesRegistrar,
    icono: 'clientes',
    color: 'amarillo',
  },
];

export function accionesPara(permisos: string[]): AccionRapida[] {
  return ACCIONES.filter((accion) => permisos.includes(accion.permiso));
}
