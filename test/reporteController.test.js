const test = require('node:test');
const assert = require('node:assert/strict');
const { Writable } = require('node:stream');
const db = require('../src/config/db');
const reportController = require('../src/controllers/reporteController');

const tenantId = '11111111-1111-4111-8111-111111111111';
const storeId = '22222222-2222-4222-8222-222222222222';

class PdfResponse extends Writable {
  constructor() {
    super();
    this.headers = {};
    this.chunks = [];
    this.statusCode = 200;
  }

  _write(chunk, encoding, callback) {
    this.chunks.push(Buffer.from(chunk));
    callback();
  }

  setHeader(name, value) {
    this.headers[name.toLowerCase()] = value;
  }

  status(code) {
    this.statusCode = code;
    return this;
  }

  json(body) {
    this.body = body;
    return this;
  }
}

test('returns daily and monthly sales and active debt totals scoped to an employee store', async () => {
  const originalQuery = db.query;
  const queries = [];
  db.query = async (query, params) => {
    queries.push({ query, params });
    if (query.includes('AVG(v.total)')) return { rows: [{ total_ventas: '900', cantidad_ventas: '5', ticket_promedio: '180' }] };
    if (query.includes('GROUP BY p.id')) return { rows: [] };
    if (query.includes('FROM clientes')) return { rows: [{ total_clientes: '4' }] };
    if (query.includes('AS ventas_mes')) {
      return { rows: [{ ventas_mes: '600', cantidad_ventas_mes: '4', ventas_hoy: '120', cantidad_ventas_hoy: '2' }] };
    }
    if (query.includes('AS deudas_activas')) return { rows: [{ deudas_activas: '75.5' }] };
    throw new Error('Unexpected report query');
  };

  try {
    const response = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; }
    };
    await reportController.obtenerDashboardSummary({
      user: { tenant_id: tenantId, rol: 'EMPLOYEE', tienda_id: storeId },
      query: {}
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.data.kpis, {
      total_ventas: 900,
      cantidad_ventas: 5,
      ticket_promedio: 180,
      total_clientes: 4,
      ventas_hoy: 120,
      cantidad_ventas_hoy: 2,
      ventas_mes: 600,
      cantidad_ventas_mes: 4,
      deudas_activas: 75.5
    });
    const periodQuery = queries.find(({ query }) => query.includes('AS ventas_mes'));
    assert.match(periodQuery.query, /America\/Caracas/);
    assert.deepEqual(periodQuery.params.slice(0, 2), [tenantId, storeId]);
    const debtQuery = queries.find(({ query }) => query.includes('AS deudas_activas'));
    assert.match(debtQuery.query, /estado_pago = 'PENDIENTE'/);
    assert.deepEqual(debtQuery.params, [tenantId, storeId]);
  } finally {
    db.query = originalQuery;
  }
});

test('generates a filtered PDF and keeps employee reports within their assigned store', async () => {
  const originalQuery = db.query;
  let capturedQuery;
  let capturedParams;
  db.query = async (query, params) => {
    capturedQuery = query;
    capturedParams = params;
    return {
      rows: Array.from({ length: 30 }, (_, index) => ({
        venta_id: '33333333-3333-4333-8333-333333333333',
        creado_en: new Date('2026-03-11T14:00:00.000Z'),
        cantidad: 2,
        precio_unitario: '15.00',
        subtotal: '30.00',
        codigo_sku: 'ABC-123',
        nombre_producto: 'Producto de prueba',
        categoria: 'Ropa'
      }))
    };
  };

  try {
    const response = new PdfResponse();
    const finished = new Promise((resolve, reject) => {
      response.once('finish', resolve);
      response.once('error', reject);
    });
    await reportController.obtenerProductosVendidosPdf({
      user: { tenant_id: tenantId, rol: 'EMPLOYEE', tienda_id: storeId },
      query: { periodo: 'week', fecha: '2026-03-11', sku: 'ABC', categoria: 'Ropa' }
    }, response);
    await finished;

    assert.equal(response.headers['content-type'], 'application/pdf');
    assert.match(response.headers['content-disposition'], /\.pdf/);
    const pdf = Buffer.concat(response.chunks);
    assert.ok(pdf.subarray(0, 5).equals(Buffer.from('%PDF-')));
    assert.ok((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length > 1);
    assert.match(capturedQuery, /v\.estado = 'COMPLETADA'/);
    assert.match(capturedQuery, /p\.codigo_sku ILIKE/);
    assert.match(capturedQuery, /p\.categoria ILIKE/);
    assert.deepEqual(capturedParams, [tenantId, storeId, '2026-03-09', '2026-03-16', '%ABC%', '%Ropa%']);
  } finally {
    db.query = originalQuery;
  }
});
