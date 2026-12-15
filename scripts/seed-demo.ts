// Pobla la base de datos con productos de imprenta, clientes (DNI y RUC válidos),
// ingresos de stock y ventas de muestra sin borrar ni duplicar datos existentes.
//
// Uso: npm run db:seed

import { obtenerDb, rutaBaseDatos } from '../src/lib/server/db/conexion.ts';
import { buscarClientePorDocumento, registrarCliente } from '../src/lib/server/repositorios/clientes.ts';
import { registrarIngreso } from '../src/lib/server/repositorios/inventario.ts';
import { buscarProductoPorSku, registrarProducto } from '../src/lib/server/repositorios/productos.ts';
import { registrarVenta } from '../src/lib/server/repositorios/ventas.ts';
import { rucValido } from '../src/lib/documentos.ts';
import type { TipoDocumento } from '../src/lib/tipos.ts';

interface ProductoSeed {
  sku: string;
  nombre: string;
  descripcion: string;
  precioCentimos: number;
  disponible: boolean;
  stockInicial: number;
}

interface ClienteSeed {
  tipoDocumento: TipoDocumento;
  numeroDocumento: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
}

const PRODUCTOS_DEMO: ProductoSeed[] = [
  {
    sku: 'PRD-000002',
    nombre: 'Volantes A5 papel couché x 1000',
    descripcion: 'Impresión full color ambas caras en papel couché 115g.',
    precioCentimos: 14500,
    disponible: true,
    stockInicial: 18,
  },
  {
    sku: 'PRD-000003',
    nombre: 'Volantes A6 papel couché x 1000',
    descripcion: 'Impresión full color una cara en papel couché 115g.',
    precioCentimos: 9500,
    disponible: true,
    stockInicial: 25,
  },
  {
    sku: 'PRD-000004',
    nombre: 'Afiches A3 full color x 100',
    descripcion: 'Afiches publicitarios tamaño A3 en papel couché 150g.',
    precioCentimos: 11800,
    disponible: true,
    stockInicial: 12,
  },
  {
    sku: 'PRD-000005',
    nombre: 'Afiches A2 full color x 50',
    descripcion: 'Afiches gran formato A2 en papel couché 150g.',
    precioCentimos: 10000,
    disponible: true,
    stockInicial: 8,
  },
  {
    sku: 'PRD-000006',
    nombre: 'Banner roll-up 85x200 cm con parante',
    descripcion: 'Estructura de aluminio con lona impresa en alta resolución y funda.',
    precioCentimos: 16500,
    disponible: true,
    stockInicial: 6,
  },
  {
    sku: 'PRD-000007',
    nombre: 'Lona banner 1x1 m con ojales',
    descripcion: 'Lona frontlit 13 oz impresa con bastilla y 4 ojales metálicos.',
    precioCentimos: 3500,
    disponible: true,
    stockInicial: 40,
  },
  {
    sku: 'PRD-000008',
    nombre: 'Talonario autocopiativo x 100 juegos',
    descripcion: 'Original + copia en papel químico tamaño 1/2 oficio numerado.',
    precioCentimos: 8500,
    disponible: true,
    stockInicial: 15,
  },
  {
    sku: 'PRD-000009',
    nombre: 'Stickers en vinil troquelados x 100',
    descripcion: 'Etiquetas adhesivas resistentes al agua de 5x5 cm.',
    precioCentimos: 4800,
    disponible: true,
    stockInicial: 30,
  },
  {
    sku: 'PRD-000010',
    nombre: 'Folders corporativos con bolsillo x 50',
    descripcion: 'Folder en folcote C14 plastificado mate con bolsillo interior.',
    precioCentimos: 22000,
    disponible: true,
    stockInicial: 3,
  },
  {
    sku: 'PRD-000011',
    nombre: 'Sellos automáticos fechadores',
    descripcion: 'Sello autoentintable con placa de goma personalizada.',
    precioCentimos: 4250,
    disponible: true,
    stockInicial: 5,
  },
  {
    sku: 'PRD-000012',
    nombre: 'Trípticos A4 couché 150g x 500',
    descripcion: 'Doblado en tres cuerpos, impresión full color tiro y retiro.',
    precioCentimos: 18000,
    disponible: true,
    stockInicial: 10,
  },
  {
    sku: 'PRD-000013',
    nombre: 'Almanaques de pared con varilla x 100',
    descripcion: 'Calendarios publicitarios 35x50 cm con varilla metálica.',
    precioCentimos: 26000,
    disponible: true,
    stockInicial: 0,
  },
  {
    sku: 'PRD-000014',
    nombre: 'Impresión fotográfica A4 papel glossy',
    descripcion: 'Impresión de alta definición en papel fotográfico 230g.',
    precioCentimos: 850,
    disponible: true,
    stockInicial: 50,
  },
  {
    sku: 'PRD-000015',
    nombre: 'Diseño gráfico de logotipo (catálogo anterior)',
    descripcion: 'Artículo referencial deshabilitado para pruebas de disponibilidad.',
    precioCentimos: 5000,
    disponible: false,
    stockInicial: 0,
  },
];

const CLIENTES_DEMO: ClienteSeed[] = [
  {
    tipoDocumento: 'DNI',
    numeroDocumento: '44582910',
    nombre: 'María Elena Quispe Condori',
    telefono: '987654321',
    correo: 'maria.quispe@ejemplo.pe',
    direccion: 'Jr. Huancavelica 345, Cercado de Lima',
  },
  {
    tipoDocumento: 'DNI',
    numeroDocumento: '71204589',
    nombre: 'Carlos Alberto Mendoza Ríos',
    telefono: '954321876',
    correo: 'cmendoza@ejemplo.pe',
    direccion: 'Av. Perú 1840, San Martín de Porres',
  },
  {
    tipoDocumento: 'DNI',
    numeroDocumento: '40918273',
    nombre: 'Lucía Fernanda Paredes Vega',
    telefono: '912345678',
    correo: null,
    direccion: 'Av. Antúnez de Mayolo 912, Los Olivos',
  },
  {
    tipoDocumento: 'RUC',
    numeroDocumento: '20512345671',
    nombre: 'RESTAURANTE SABOR CRIOLLO S.A.C.',
    telefono: '015221144',
    correo: 'facturacion@saborcriollo.ejemplo.pe',
    direccion: 'Av. Universitaria 1420, Los Olivos',
  },
  {
    tipoDocumento: 'RUC',
    numeroDocumento: '20601234565',
    nombre: 'CLÍNICA DENTAL SONRISA PERÚ E.I.R.L.',
    telefono: '014338899',
    correo: 'administracion@sonrisaperu.ejemplo.pe',
    direccion: 'Jr. Camaná 450, Cercado de Lima',
  },
  {
    tipoDocumento: 'RUC',
    numeroDocumento: '20481234566',
    nombre: 'DISTRIBUIDORA COMERCIAL ANDINA S.R.L.',
    telefono: '013667788',
    correo: 'compras@andina.ejemplo.pe',
    direccion: 'Av. Argentina 2150, Cercado de Lima',
  },
  {
    tipoDocumento: 'RUC',
    numeroDocumento: '10421589637',
    nombre: 'ROJAS SALAZAR JORGE LUIS',
    telefono: '998877665',
    correo: 'jrojas@ejemplo.pe',
    direccion: 'Av. Túpac Amaru 890, Comas',
  },
];

const db = obtenerDb();
console.log(`Base de datos: ${rutaBaseDatos()}`);

const admin = db.prepare("SELECT id FROM usuarios WHERE correo = 'admin@sifprint.test'").get() as { id: number } | undefined;
const vendedor = db.prepare("SELECT id FROM usuarios WHERE correo = 'vendedor@sifprint.test'").get() as
  | { id: number }
  | undefined;

const usuarioAdminId = admin?.id ?? (db.prepare('SELECT id FROM usuarios ORDER BY id LIMIT 1').get() as { id: number }).id;
const usuarioVendedorId = vendedor?.id ?? usuarioAdminId;

let productosCreados = 0;
for (const item of PRODUCTOS_DEMO) {
  const existente = buscarProductoPorSku(item.sku);
  if (existente) {
    console.log(`- Producto ${item.sku}: ya existe (${existente.nombre}), no se modifica.`);
    continue;
  }
  const creado = registrarProducto({
    sku: item.sku,
    nombre: item.nombre,
    descripcion: item.descripcion,
    precioCentimos: item.precioCentimos,
    disponible: item.disponible,
  });
  if (item.stockInicial > 0) {
    registrarIngreso({ productoId: creado.id, cantidad: item.stockInicial, motivo: 'Carga inicial de catálogo de prueba' }, usuarioAdminId);
  }
  productosCreados++;
  console.log(`+ Producto ${creado.sku}: ${creado.nombre} (stock: ${item.stockInicial})`);
}

let clientesCreados = 0;
for (const c of CLIENTES_DEMO) {
  if (c.tipoDocumento === 'RUC' && !rucValido(c.numeroDocumento)) {
    throw new Error(`RUC inválido en datos semilla: ${c.numeroDocumento}`);
  }
  const existente = buscarClientePorDocumento(c.numeroDocumento);
  if (existente) {
    console.log(`- Cliente ${c.numeroDocumento}: ya existe (${existente.nombre}), no se modifica.`);
    continue;
  }
  const creado = registrarCliente(c);
  clientesCreados++;
  console.log(`+ Cliente ${creado.tipoDocumento} ${creado.numeroDocumento}: ${creado.nombre}`);
}

const totalVentas = (db.prepare('SELECT count(*) AS n FROM ventas').get() as { n: number }).n;
if (totalVentas < 6) {
  const ventasMuestra = [
    {
      documento: '20512345671',
      metodoPago: 'transferencia',
      detallesAdicionales: 'Adelanto S/ 200.00 vía transferencia. Saldo pendiente al entregar.',
      items: [
        { sku: 'PRD-000002', cantidad: 2 },
        { sku: 'PRD-000009', cantidad: 3 },
      ],
    },
    {
      documento: '44582910',
      metodoPago: 'efectivo',
      detallesAdicionales: null,
      items: [
        { sku: 'PRD-000004', cantidad: 1 },
        { sku: 'PRD-000014', cantidad: 4 },
      ],
    },
    {
      documento: '20601234565',
      metodoPago: 'billetera',
      detallesAdicionales: 'Diseño aprobado por WhatsApp. Recoge jueves 5:00 p. m.',
      items: [
        { sku: 'PRD-000006', cantidad: 1 },
        { sku: 'PRD-000008', cantidad: 2 },
      ],
    },
  ];

  for (const ventaCfg of ventasMuestra) {
    const cliente = buscarClientePorDocumento(ventaCfg.documento);
    if (!cliente) continue;
    const lineas: { productoId: number; cantidad: number }[] = [];
    for (const it of ventaCfg.items) {
      const prod = buscarProductoPorSku(it.sku);
      if (prod && prod.disponible && prod.stock >= it.cantidad) {
        lineas.push({ productoId: prod.id, cantidad: it.cantidad });
      }
    }
    if (lineas.length === 0) continue;
    const venta = registrarVenta(
      {
        clienteId: cliente.id,
        metodoPago: ventaCfg.metodoPago,
        detallesAdicionales: ventaCfg.detallesAdicionales,
        lineas,
      },
      usuarioVendedorId,
    );
    console.log(`+ Venta #${venta.id} registrada para ${cliente.nombre} (${venta.metodoPago}).`);
  }
} else {
  console.log(`- Ventas existentes (${totalVentas}): no se agregan ventas de muestra adicionales.`);
}

db.close();
console.log(`Listo. Productos agregados: ${productosCreados}, clientes agregados: ${clientesCreados}.`);
