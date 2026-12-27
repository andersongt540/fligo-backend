const test = require('node:test');
const assert = require('node:assert/strict');
const proveedorController = require('../src/controllers/proveedorController');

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
