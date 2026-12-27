const MAX_IMPORT_ROWS = 200;
const MAX_MONEY = 9999999999.99;

function textValue(value, field, maxLength, rowNumber, errors, required = false) {
  if (value === undefined || value === null || value === '') {
    if (required) errors.push({ fila: rowNumber, error: `${field} es obligatorio.` });
    return null;
  }
  if (typeof value !== 'string') {
    errors.push({ fila: rowNumber, error: `${field} debe ser texto.` });
    return null;
  }
  const text = value.trim();
  if (!text) {
    if (required) errors.push({ fila: rowNumber, error: `${field} es obligatorio.` });
    return null;
  }
  if (text.length > maxLength) errors.push({ fila: rowNumber, error: `${field} supera ${maxLength} caracteres.` });
  return text;
}

function moneyValue(value, field, rowNumber, errors, required = false) {
  if (value === undefined || value === null || value === '') {
    if (required) errors.push({ fila: rowNumber, error: `${field} es obligatorio.` });
    return 0;
  }
  if (typeof value !== 'number' && typeof value !== 'string') {
    errors.push({ fila: rowNumber, error: `${field} debe ser un monto válido.` });
    return 0;
  }
  const normalized = typeof value === 'string' ? value.trim().replace(',', '.') : value;
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0 || amount > MAX_MONEY) {
    errors.push({ fila: rowNumber, error: `${field} debe ser un monto válido entre 0 y ${MAX_MONEY}.` });
    return 0;
  }
  return Math.round(amount * 100) / 100;
}

function integerValue(value, field, defaultValue, rowNumber, errors) {
  if (value === undefined || value === null || value === '') return defaultValue;
  if (typeof value !== 'number' && typeof value !== 'string') {
    errors.push({ fila: rowNumber, error: `${field} debe ser un entero no negativo.` });
    return defaultValue;
  }
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 2147483647) {
    errors.push({ fila: rowNumber, error: `${field} debe ser un entero no negativo.` });
    return defaultValue;
  }
  return number;
}

exports.normalizeProductImport = (rows, { includeStock = false } = {}) => {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { products: [], errors: [{ fila: 0, error: 'El archivo debe incluir al menos un producto.' }] };
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    return { products: [], errors: [{ fila: 0, error: `El máximo permitido es ${MAX_IMPORT_ROWS} productos por importación.` }] };
  }

  const products = [];
  const errors = [];
  const skus = new Set();
  rows.forEach((row, index) => {
    const rowNumber = index + 2;
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      errors.push({ fila: rowNumber, error: 'La fila no tiene un formato válido.' });
      return;
    }
    const codigo_sku = textValue(row.codigo_sku, 'SKU', 50, rowNumber, errors, true);
    const nombre = textValue(row.nombre, 'Nombre', 150, rowNumber, errors, true);
    const codigo_barras = textValue(row.codigo_barras, 'Código de barras', 100, rowNumber, errors);
    const descripcion = textValue(row.descripcion, 'Descripción', 2000, rowNumber, errors);
    const categoria = textValue(row.categoria, 'Categoría', 80, rowNumber, errors) || 'General';
    const codigo_proveedor = textValue(row.codigo_proveedor, 'Código del proveedor', 80, rowNumber, errors);
    const precio_base = moneyValue(row.precio_base, 'Precio de venta', rowNumber, errors, true);
    const costo = moneyValue(row.costo, 'Costo', rowNumber, errors);
    const stock_inicial = includeStock
      ? integerValue(row.stock_inicial, 'Stock inicial', 0, rowNumber, errors)
      : 0;
    const stock_minimo = includeStock
      ? integerValue(row.stock_minimo, 'Stock mínimo', 5, rowNumber, errors)
      : 5;

    if (codigo_sku) {
      const normalizedSku = codigo_sku.toLowerCase();
      if (skus.has(normalizedSku)) errors.push({ fila: rowNumber, error: `El SKU "${codigo_sku}" está repetido en el archivo.` });
      skus.add(normalizedSku);
    }
    products.push({
      codigo_sku, nombre, codigo_barras, descripcion, categoria,
      precio_base, costo, codigo_proveedor, stock_inicial, stock_minimo
    });
  });
  return { products, errors };
};

function valuesClause(rows, columns, tenantId) {
  const params = [];
  const placeholders = rows.map(row => {
    const rowParams = [tenantId, ...columns.map(column => row[column])];
    const start = params.length + 1;
    params.push(...rowParams);
    return `(${rowParams.map((_, index) => `$${start + index}`).join(', ')})`;
  });
  return { placeholders: placeholders.join(', '), params };
}

exports.saveProductImport = async (client, { tenantId, supplierId, products, storeId, userId }) => {
  const productColumns = ['codigo_sku', 'codigo_barras', 'nombre', 'descripcion', 'categoria', 'precio_base', 'costo'];
  const productBatch = valuesClause(products, productColumns, tenantId);
  const createdResult = await client.query(
    `INSERT INTO productos (tenant_id, ${productColumns.join(', ')})
     VALUES ${productBatch.placeholders}
     RETURNING id, codigo_sku`,
    productBatch.params
  );
  const productIds = new Map(createdResult.rows.map(product => [product.codigo_sku, product.id]));

  const supplierRows = products.map(product => ({
    proveedor_id: supplierId,
    producto_id: productIds.get(product.codigo_sku),
    codigo_proveedor: product.codigo_proveedor,
    costo_ultimo: product.costo
  }));
  const supplierBatch = valuesClause(supplierRows, ['proveedor_id', 'producto_id', 'codigo_proveedor', 'costo_ultimo'], tenantId);
  await client.query(
    `INSERT INTO proveedor_productos (tenant_id, proveedor_id, producto_id, codigo_proveedor, costo_ultimo)
     VALUES ${supplierBatch.placeholders}`,
    supplierBatch.params
  );

  if (storeId) {
    const inventoryRows = products.map(product => ({
      tienda_id: storeId,
      producto_id: productIds.get(product.codigo_sku),
      stock_actual: product.stock_inicial,
      stock_minimo: product.stock_minimo
    }));
    const inventoryBatch = valuesClause(inventoryRows, ['tienda_id', 'producto_id', 'stock_actual', 'stock_minimo'], tenantId);
    await client.query(
      `INSERT INTO inventario_tienda (tenant_id, tienda_id, producto_id, stock_actual, stock_minimo)
       VALUES ${inventoryBatch.placeholders}`,
      inventoryBatch.params
    );

    const stockedRows = products.filter(product => product.stock_inicial > 0);
    if (stockedRows.length) {
      const movementParams = [];
      const movementPlaceholders = stockedRows.map(product => {
        const start = movementParams.length + 1;
        movementParams.push(tenantId, storeId, productIds.get(product.codigo_sku), userId || null, product.stock_inicial);
        return `($${start}, $${start + 1}, $${start + 2}, $${start + 3}, 'ENTRADA', $${start + 4}, $${start + 4}, 'Carga masiva de inventario')`;
      }).join(', ');
      await client.query(
        `INSERT INTO movimientos_inventario
         (tenant_id, tienda_id, producto_id, usuario_id, tipo_movimiento, cantidad, stock_resultante, motivo)
         VALUES ${movementPlaceholders}`,
        movementParams
      );
    }
  } else {
    await client.query(
      `INSERT INTO inventario_tienda (tenant_id, tienda_id, producto_id, stock_actual, stock_minimo)
       SELECT $1, t.id, p.id, 0, 5
       FROM tiendas t
       CROSS JOIN productos p
       WHERE t.tenant_id = $1 AND t.activa = TRUE
         AND p.tenant_id = $1 AND p.codigo_sku = ANY($2::text[])`,
      [tenantId, products.map(product => product.codigo_sku)]
    );
  }

  return createdResult.rows;
};
