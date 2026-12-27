const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/config/db');
const productoController = require('../src/controllers/productoController');
const proveedorController = require('../src/controllers/proveedorController');
const { normalizeProductImport } = require('../src/utils/productImport');

const tenantId = '44444444-4444-4444-8444-444444444444';
const storeId = '22222222-2222-4222-8222-222222222222';
const supplierId = '11111111-1111-4111-8111-111111111111';
const productId = '33333333-3333-4333-8333-333333333333';
const userId = '66666666-6666-4666-8666-666666666666';

function responseMock() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function importRow(overrides = {}) {
  return {
    codigo_sku: 'SKU-IMPORT-1',
    nombre: 'Producto importado',
    categoria: 'General',
    precio_base: '12.50',
    costo: '7.25',
    codigo_proveedor: 'PROV-1',
    stock_inicial: '4',
    stock_minimo: '2',
    ...overrides
  };
}

test('validates imported rows and reports duplicate SKUs before writing', () => {
  const result = normalizeProductImport([
    importRow(),
    importRow({ codigo_sku: 'SKU-IMPORT-1' }),
    importRow({ codigo_sku: 'SKU-3', precio_base: '-1' })
  ], { includeStock: true });

  assert.equal(result.products.length, 3);
  assert.equal(result.errors.length, 2);
  assert.match(result.errors[0].error, /repetido/);
  assert.match(result.errors[1].error, /Precio de venta/);
});

test('imports inventory products with supplier links, stock, and movement history', async t => {
  const originalConnect = db.pool.connect;
  const statements = [];
  db.pool.connect = async () => ({
    query: async (query, params) => {
      statements.push({ query, params });
      if (query.includes('FROM tiendas')) return { rows: [{ id: storeId }] };
      if (query.includes('FROM proveedores')) return { rows: [{ id: supplierId }] };
      if (query.includes('INSERT INTO productos')) return { rows: [{ id: productId, codigo_sku: params[1] }] };
      return { rows: [] };
    },
    release() {}
  });
  t.after(() => { db.pool.connect = originalConnect; });

  const response = responseMock();
  await productoController.importarProductos({
    body: { proveedor_id: supplierId, tienda_id: storeId, productos: [importRow()] },
    user: { tenant_id: tenantId, tienda_id: storeId, user_id: userId, rol: 'SUPERADMIN' }
  }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.data.importados, 1);
  assert.ok(statements.some(item => item.query.includes('INSERT INTO proveedor_productos')
    && item.params.includes(supplierId) && item.params.includes(productId)));
  assert.ok(statements.some(item => item.query.includes('INSERT INTO inventario_tienda')
    && item.params.includes(storeId) && item.params.includes(4)));
  assert.ok(statements.some(item => item.query.includes('INSERT INTO movimientos_inventario')
    && item.params.includes(4)));
  assert.equal(statements[statements.length - 1].query, 'COMMIT');
});

test('imports provider merchandise and initializes empty stock in active stores', async t => {
  const originalConnect = db.pool.connect;
  let inventoryInitialization;
  const statements = [];
  db.pool.connect = async () => ({
    query: async (query, params) => {
      statements.push({ query, params });
      if (query.includes('FROM proveedores')) return { rows: [{ id: supplierId }] };
      if (query.includes('INSERT INTO productos')) return { rows: [{ id: productId, codigo_sku: params[1] }] };
      if (query.includes('INSERT INTO proveedor_productos')) return { rows: [] };
      if (query.includes('INSERT INTO inventario_tienda')) {
        inventoryInitialization = { query, params };
        return { rows: [] };
      }
      return { rows: [] };
    },
    release() {}
  });
  t.after(() => { db.pool.connect = originalConnect; });

  const response = responseMock();
  await proveedorController.importarProductosProveedor({
    params: { id: supplierId },
    body: { productos: [importRow()] },
    user: { tenant_id: tenantId, rol: 'SUPERADMIN' }
  }, response);

  assert.equal(response.statusCode, 201);
  assert.ok(inventoryInitialization.query.includes('0, 5'));
  assert.equal(statements[statements.length - 1].query, 'COMMIT');
});

test('rolls back the whole import when a SKU already exists', async t => {
  const originalConnect = db.pool.connect;
  const statements = [];
  db.pool.connect = async () => ({
    query: async query => {
      statements.push(query);
      if (query.includes('FROM proveedores')) return { rows: [{ id: supplierId }] };
      if (query.includes('INSERT INTO productos')) throw Object.assign(new Error('duplicate SKU'), { code: '23505' });
      return { rows: [] };
    },
    release() {}
  });
  t.after(() => { db.pool.connect = originalConnect; });

  const response = responseMock();
  await proveedorController.importarProductosProveedor({
    params: { id: supplierId },
    body: { productos: [importRow()] },
    user: { tenant_id: tenantId, rol: 'SUPERADMIN' }
  }, response);

  assert.equal(response.statusCode, 409);
  assert.equal(statements[statements.length - 1], 'ROLLBACK');
});

test('rejects invalid import data before opening a database transaction', async () => {
  const response = responseMock();
  await productoController.importarProductos({
    body: { proveedor_id: supplierId, tienda_id: storeId, productos: [importRow({ precio_base: '' })] },
    user: { tenant_id: tenantId, rol: 'SUPERADMIN' }
  }, response);

  assert.equal(response.statusCode, 400);
  assert.ok(response.body.errors.length > 0);
});
