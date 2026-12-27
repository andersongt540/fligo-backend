const test = require('node:test');
const assert = require('node:assert/strict');
const proveedorController = require('../src/controllers/proveedorController');
const productoController = require('../src/controllers/productoController');
const productoRoutes = require('../src/routes/productoRoutes');
const proveedorRoutes = require('../src/routes/proveedorRoutes');
const db = require('../src/config/db');

function responseMock() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('requires a supplier name and validates optional supplier fields', async () => {
  const missingName = responseMock();
  await proveedorController.crearProveedor({ body: { nombre: '  ' } }, missingName);
  assert.equal(missingName.statusCode, 400);

  const invalidField = responseMock();
  await proveedorController.crearProveedor({ body: { nombre: 'Proveedor', telefono: 123 } }, invalidField);
  assert.equal(invalidField.statusCode, 400);
});

test('rejects invalid purchase modality and payment method before opening a transaction', async () => {
  const response = responseMock();
  await proveedorController.registrarCompra({
    params: { id: '11111111-1111-4111-8111-111111111111' },
    body: {
      tienda_id: '22222222-2222-4222-8222-222222222222',
      modalidad: 'CONTADO',
      metodo_pago: 'INVALIDO',
      productos: [{ producto_id: '33333333-3333-4333-8333-333333333333', cantidad: 1, costo_unitario: 5 }]
    },
    user: { tenant_id: '44444444-4444-4444-8444-444444444444' }
  }, response);

  assert.equal(response.statusCode, 400);
});

test('rejects an abono above the database-supported amount range', async () => {
  const response = responseMock();
  await proveedorController.registrarPagoCompra({
    params: { compraId: '11111111-1111-4111-8111-111111111111' },
    body: { monto: 10000000000, metodo_pago: 'EFECTIVO' }
  }, response);

  assert.equal(response.statusCode, 400);
});

test('rejects a blank unit cost rather than treating it as a free item', async () => {
  const response = responseMock();
  await proveedorController.registrarCompra({
    params: { id: '11111111-1111-4111-8111-111111111111' },
    body: {
      tienda_id: '22222222-2222-4222-8222-222222222222',
      modalidad: 'CREDITO',
      productos: [{ producto_id: '33333333-3333-4333-8333-333333333333', cantidad: 1, costo_unitario: '' }]
    },
    user: { tenant_id: '44444444-4444-4444-8444-444444444444' }
  }, response);

  assert.equal(response.statusCode, 400);
});

test('requires a supplier when creating an inventory product', async () => {
  const response = responseMock();
  await productoController.crearProducto({
    body: { codigo_sku: 'SKU-1', nombre: 'Producto', precio_base: 10 },
    user: { tenant_id: '44444444-4444-4444-8444-444444444444' }
  }, response);

  assert.equal(response.statusCode, 400);
});

test('stores the selected supplier when creating an inventory product', async t => {
  const tenantId = '44444444-4444-4444-8444-444444444444';
  const storeId = '22222222-2222-4222-8222-222222222222';
  const supplierId = '11111111-1111-4111-8111-111111111111';
  const productId = '33333333-3333-4333-8333-333333333333';
  let supplierLink;
  const originalConnect = db.pool.connect;
  db.pool.connect = async () => ({
    query: async (query, params) => {
      if (query.includes('FROM tiendas')) return { rows: [{ id: storeId }] };
      if (query.includes('FROM proveedores')) return { rows: [{ id: supplierId }] };
      if (query.includes('INSERT INTO productos')) return { rows: [{ id: productId }] };
      if (query.includes('INSERT INTO proveedor_productos')) supplierLink = params;
      return { rows: [] };
    },
    release() {}
  });
  t.after(() => { db.pool.connect = originalConnect; });

  const response = responseMock();
  await productoController.crearProducto({
    body: {
      codigo_sku: 'SKU-1',
      codigo_proveedor: 'PROV-1',
      nombre: 'Producto',
      precio_base: 10,
      costo: 5,
      proveedor_id: supplierId,
      tienda_id: storeId
    },
    user: { tenant_id: tenantId, tienda_id: storeId, user_id: '66666666-6666-4666-8666-666666666666', rol: 'SUPERADMIN' }
  }, response);

  assert.equal(response.statusCode, 201);
  assert.deepEqual(supplierLink, [tenantId, supplierId, productId, 'PROV-1', 5]);
});

test('allows SUPERADMIN to manage products and suppliers', () => {
  const roleGuard = (router, path) => router.stack
    .find(layer => layer.route?.path === path && layer.route.methods.post)
    .route.stack[0].handle;
  const guards = [
    roleGuard(productoRoutes, '/'),
    roleGuard(productoRoutes, '/importar'),
    roleGuard(proveedorRoutes, '/'),
    roleGuard(proveedorRoutes, '/:id/productos/importar')
  ];
  for (const guard of guards) {
    const response = responseMock();
    let continued = false;
    guard({ user: { rol: 'SUPERADMIN' } }, response, () => { continued = true; });
    assert.equal(continued, true);
    assert.equal(response.statusCode, 200);
  }
});
