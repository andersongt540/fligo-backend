const db = require('../config/db');
const { activeStore, isUuid } = require('../utils/tenantValidation');
const { normalizeProductImport, saveProductImport } = require('../utils/productImport');

const metodosPago = new Set(['EFECTIVO', 'TRANSFERENCIA', 'PAGO_MOVIL', 'TARJETA', 'DIVISA', 'OTRO']);
const maxAmountCents = 999999999999n;

function cents(value) {
  if (value === '' || value === null || value === undefined) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 9999999999.99) return null;
  return BigInt(Math.round(amount * 100));
}

function dateIsValid(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function supplierValues(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { nombre, rif, email, telefono, direccion, notas } = body;
  const optionalValues = [rif, email, telefono, direccion, notas];
  if (typeof nombre !== 'string' || !nombre.trim()
    || optionalValues.some(value => value !== undefined && value !== null && typeof value !== 'string')) return null;
  return [nombre.trim(), ...optionalValues.map(value => typeof value === 'string' ? value.trim() || null : null)];
}

exports.listarProveedores = async (req, res) => {
  try {
    const result = await db.query(
      `SELECT p.*,
        (SELECT COUNT(*)::int FROM proveedor_productos pp
         JOIN productos pr ON pr.id = pp.producto_id AND pr.tenant_id = pp.tenant_id AND pr.activo = TRUE
         WHERE pp.proveedor_id = p.id AND pp.tenant_id = p.tenant_id) AS productos_count,
        (SELECT COUNT(*)::int FROM compras_proveedor cp
         WHERE cp.proveedor_id = p.id AND cp.tenant_id = p.tenant_id) AS compras_count,
        COALESCE((SELECT SUM(cp.subtotal) FROM compras_proveedor cp
         WHERE cp.proveedor_id = p.id AND cp.tenant_id = p.tenant_id), 0) AS total_compras,
        COALESCE((SELECT SUM(cp.saldo_pendiente) FROM compras_proveedor cp
         WHERE cp.proveedor_id = p.id AND cp.tenant_id = p.tenant_id), 0) AS saldo_pendiente
       FROM proveedores p
       WHERE p.tenant_id = $1 AND p.activo = TRUE
       ORDER BY p.nombre ASC`,
      [req.user.tenant_id]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    console.error('Error en listarProveedores [Fligo]:', error);
    res.status(500).json({ success: false, error: 'Error al consultar los proveedores.' });
  }
};

exports.crearProveedor = async (req, res) => {
  const values = supplierValues(req.body || {});
  if (!values) return res.status(400).json({ success: false, error: 'El nombre del proveedor es obligatorio.' });

  try {
    const result = await db.query(
      `INSERT INTO proveedores (tenant_id, nombre, rif, email, telefono, direccion, notas)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [req.user.tenant_id, ...values]
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(400).json({ success: false, error: 'Ya existe un proveedor con ese RIF.' });
    console.error('Error en crearProveedor [Fligo]:', error);
    res.status(500).json({ success: false, error: 'Error al registrar el proveedor.' });
  }
};

exports.actualizarProveedor = async (req, res) => {
  const values = supplierValues(req.body || {});
  if (!isUuid(req.params.id) || !values) {
    return res.status(400).json({ success: false, error: 'El identificador y el nombre del proveedor son obligatorios.' });
  }
  try {
    const result = await db.query(
      `UPDATE proveedores
       SET nombre = $1, rif = $2, email = $3, telefono = $4, direccion = $5, notas = $6,
           actualizado_en = CURRENT_TIMESTAMP
       WHERE id = $7 AND tenant_id = $8 AND activo = TRUE
       RETURNING *`,
      [...values, req.params.id, req.user.tenant_id]
    );
    if (!result.rows.length) return res.status(404).json({ success: false, error: 'Proveedor no encontrado.' });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(400).json({ success: false, error: 'Ya existe un proveedor con ese RIF.' });
    console.error('Error en actualizarProveedor [Fligo]:', error);
    res.status(500).json({ success: false, error: 'Error al actualizar el proveedor.' });
  }
};

exports.obtenerProveedor = async (req, res) => {
  const { id } = req.params;
  if (!isUuid(id)) return res.status(400).json({ success: false, error: 'El identificador del proveedor no es válido.' });
  try {
    const supplierResult = await db.query(
      `SELECT p.*,
        (SELECT COUNT(*)::int FROM proveedor_productos pp
         JOIN productos pr ON pr.id = pp.producto_id AND pr.tenant_id = pp.tenant_id AND pr.activo = TRUE
         WHERE pp.proveedor_id = p.id AND pp.tenant_id = p.tenant_id) AS productos_count,
        (SELECT COUNT(*)::int FROM compras_proveedor cp
         WHERE cp.proveedor_id = p.id AND cp.tenant_id = p.tenant_id) AS compras_count,
        COALESCE((SELECT SUM(cp.subtotal) FROM compras_proveedor cp
         WHERE cp.proveedor_id = p.id AND cp.tenant_id = p.tenant_id), 0) AS total_compras,
        COALESCE((SELECT SUM(cp.saldo_pendiente) FROM compras_proveedor cp
         WHERE cp.proveedor_id = p.id AND cp.tenant_id = p.tenant_id), 0) AS saldo_pendiente
       FROM proveedores p WHERE p.id = $1 AND p.tenant_id = $2 AND p.activo = TRUE`,
      [id, req.user.tenant_id]
    );
    if (!supplierResult.rows.length) return res.status(404).json({ success: false, error: 'Proveedor no encontrado.' });

    const productsResult = await db.query(
      `SELECT pr.id, pr.nombre, pr.codigo_sku, pr.categoria, pr.precio_base, pr.costo,
        pp.codigo_proveedor, pp.costo_ultimo,
        COALESCE((SELECT SUM(i.stock_actual) FROM inventario_tienda i
          WHERE i.producto_id = pr.id AND i.tenant_id = pr.tenant_id), 0)::int AS stock_actual,
        COALESCE((SELECT SUM(i.stock_minimo) FROM inventario_tienda i
          WHERE i.producto_id = pr.id AND i.tenant_id = pr.tenant_id), 0)::int AS stock_minimo,
        COALESCE((SELECT SUM(dc.cantidad) FROM detalle_compra_proveedor dc
          JOIN compras_proveedor cp ON cp.id = dc.compra_id
          WHERE dc.producto_id = pr.id AND cp.proveedor_id = pp.proveedor_id
            AND cp.tenant_id = pp.tenant_id), 0)::int AS unidades_compradas,
        COALESCE((SELECT SUM(dv.cantidad) FROM detalle_venta dv
          JOIN ventas v ON v.id = dv.venta_id
          WHERE dv.producto_id = pr.id AND v.tenant_id = pr.tenant_id AND v.estado <> 'ANULADA'), 0)::int AS unidades_vendidas
       FROM proveedor_productos pp
       JOIN productos pr ON pr.id = pp.producto_id AND pr.tenant_id = pp.tenant_id AND pr.activo = TRUE
       WHERE pp.proveedor_id = $1 AND pp.tenant_id = $2
       ORDER BY pr.nombre ASC`,
      [id, req.user.tenant_id]
    );
    res.json({ success: true, data: { ...supplierResult.rows[0], productos: productsResult.rows } });
  } catch (error) {
    console.error('Error en obtenerProveedor [Fligo]:', error);
    res.status(500).json({ success: false, error: 'Error al consultar el proveedor.' });
  }
};

exports.crearProductoProveedor = async (req, res) => {
  const { id } = req.params;
  const { nombre, codigo_sku, codigo_barras, categoria, precio_base, costo, codigo_proveedor } = req.body || {};
  const precioCents = cents(precio_base);
  const costoCents = cents(costo ?? 0);
  const optionalValues = [codigo_barras, categoria, codigo_proveedor];
  if (!isUuid(id) || typeof nombre !== 'string' || !nombre.trim()
    || typeof codigo_sku !== 'string' || !codigo_sku.trim()
    || precioCents === null || costoCents === null
    || optionalValues.some(value => value !== undefined && value !== null && typeof value !== 'string')) {
    return res.status(400).json({ success: false, error: 'Nombre, SKU, precio y costo deben ser válidos.' });
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const supplier = await client.query(
      'SELECT id FROM proveedores WHERE id = $1 AND tenant_id = $2 AND activo = TRUE FOR UPDATE',
      [id, req.user.tenant_id]
    );
    if (!supplier.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: 'Proveedor no encontrado.' });
    }
    const productResult = await client.query(
      `INSERT INTO productos (tenant_id, codigo_sku, codigo_barras, nombre, categoria, precio_base, costo)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [req.user.tenant_id, codigo_sku.trim(), codigo_barras?.trim() || null, nombre.trim(), categoria?.trim() || 'General', Number(precioCents) / 100, Number(costoCents) / 100]
    );
    const product = productResult.rows[0];
    await client.query(
      `INSERT INTO proveedor_productos (tenant_id, proveedor_id, producto_id, codigo_proveedor, costo_ultimo)
       VALUES ($1, $2, $3, $4, $5)`,
      [req.user.tenant_id, id, product.id, codigo_proveedor?.trim() || null, Number(costoCents) / 100]
    );
    await client.query(
      `INSERT INTO inventario_tienda (tenant_id, tienda_id, producto_id, stock_actual, stock_minimo)
       SELECT $1, t.id, $2, 0, 5 FROM tiendas t WHERE t.tenant_id = $1 AND t.activa = TRUE`,
      [req.user.tenant_id, product.id]
    );
    await client.query('COMMIT');
    res.status(201).json({ success: true, data: product });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') return res.status(400).json({ success: false, error: 'El SKU ya existe en la empresa.' });
    console.error('Error en crearProductoProveedor [Fligo]:', error);
    res.status(500).json({ success: false, error: 'Error al registrar la mercancía del proveedor.' });
  } finally {
    client.release();
  }
};

exports.importarProductosProveedor = async (req, res) => {
  const { id } = req.params;
  const { products, errors } = normalizeProductImport(req.body?.productos);
  if (!isUuid(id)) return res.status(400).json({ success: false, error: 'El identificador del proveedor no es válido.' });
  if (errors.length) {
    return res.status(400).json({ success: false, error: 'Corrige los errores del archivo antes de importar.', errors });
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const supplier = await client.query(
      'SELECT id FROM proveedores WHERE id = $1 AND tenant_id = $2 AND activo = TRUE FOR UPDATE',
      [id, req.user.tenant_id]
    );
    if (!supplier.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: 'Proveedor no encontrado.' });
    }
    const created = await saveProductImport(client, {
      tenantId: req.user.tenant_id,
      supplierId: id,
      products
    });
    await client.query('COMMIT');
    res.status(201).json({
      success: true,
      data: { importados: created.length, productos: created }
    });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      return res.status(409).json({ success: false, error: 'Uno o más SKU ya existen en el inventario. No se importó ningún producto.' });
    }
    console.error('Error en importarProductosProveedor [Fligo]:', error);
    res.status(500).json({ success: false, error: 'Error al importar la mercancía del proveedor.' });
  } finally {
    client.release();
  }
};

exports.registrarCompra = async (req, res) => {
  const { id } = req.params;
  const { productos, tienda_id, modalidad, metodo_pago, referencia, fecha_vencimiento, notas } = req.body || {};
  const tenantId = req.user.tenant_id;
  const storeId = tienda_id || req.user.tienda_id;
  const optionalTextValues = [referencia, notas, fecha_vencimiento];
  if (!isUuid(id) || !isUuid(storeId) || !Array.isArray(productos) || !productos.length || productos.length > 100) {
    return res.status(400).json({ success: false, error: 'Proveedor, sucursal y al menos un producto son obligatorios.' });
  }
  if (optionalTextValues.some(value => value !== undefined && value !== null && typeof value !== 'string')) {
    return res.status(400).json({ success: false, error: 'Referencia, notas y fecha deben tener un formato válido.' });
  }
  if (!['CONTADO', 'CREDITO'].includes(modalidad)
    || (modalidad === 'CONTADO' && !metodosPago.has(metodo_pago))
    || (modalidad === 'CREDITO' && metodo_pago !== undefined && metodo_pago !== '')) {
    return res.status(400).json({ success: false, error: 'La modalidad o el método de pago no son válidos.' });
  }
  if (modalidad === 'CREDITO' && fecha_vencimiento && !dateIsValid(fecha_vencimiento)) {
    return res.status(400).json({ success: false, error: 'La fecha de vencimiento no es válida.' });
  }
  const items = [];
  let totalCents = 0n;
  for (const item of productos) {
    if (!item || !isUuid(item.producto_id) || !Number.isInteger(Number(item.cantidad))
      || Number(item.cantidad) < 1 || Number(item.cantidad) > 2147483647) {
      return res.status(400).json({ success: false, error: 'Cada línea requiere un producto y una cantidad entera positiva.' });
    }
    const unitCostCents = cents(item.costo_unitario);
    if (unitCostCents === null) return res.status(400).json({ success: false, error: 'El costo unitario debe ser válido y no negativo.' });
    const lineCents = unitCostCents * BigInt(Number(item.cantidad));
    totalCents += lineCents;
    if (totalCents > maxAmountCents) return res.status(400).json({ success: false, error: 'El total de la compra supera el monto permitido.' });
    items.push({ producto_id: item.producto_id, cantidad: Number(item.cantidad), costo_unitario: Number(unitCostCents) / 100, subtotal: Number(lineCents) / 100 });
  }
  if (totalCents === 0n) return res.status(400).json({ success: false, error: 'El total de la compra debe ser mayor que cero.' });

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    if (!(await activeStore(client, tenantId, storeId))
      || (req.user.rol === 'EMPLOYEE' && storeId !== req.user.tienda_id)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, error: 'La sucursal no pertenece a la empresa o no está asignada a este usuario.' });
    }
    const supplier = await client.query(
      'SELECT id FROM proveedores WHERE id = $1 AND tenant_id = $2 AND activo = TRUE FOR UPDATE',
      [id, tenantId]
    );
    if (!supplier.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: 'Proveedor no encontrado.' });
    }

    const purchaseTotal = Number(totalCents) / 100;
    const paid = modalidad === 'CONTADO' ? purchaseTotal : 0;
    const balance = purchaseTotal - paid;
    const purchaseResult = await client.query(
      `INSERT INTO compras_proveedor
       (tenant_id, tienda_id, proveedor_id, usuario_id, referencia, modalidad, subtotal, monto_pagado, saldo_pendiente, estado_pago, fecha_vencimiento, notas)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [tenantId, storeId, id, req.user.user_id, referencia?.trim() || null, modalidad, purchaseTotal, paid, balance, balance > 0 ? 'PENDIENTE' : 'PAGADA', modalidad === 'CREDITO' ? fecha_vencimiento || null : null, notas?.trim() || null]
    );
    const purchase = purchaseResult.rows[0];

    for (const item of items) {
      const productResult = await client.query(
        `SELECT pr.id, pr.nombre, pr.codigo_sku
         FROM proveedor_productos pp
         JOIN productos pr ON pr.id = pp.producto_id AND pr.tenant_id = pp.tenant_id
         WHERE pp.tenant_id = $1 AND pp.proveedor_id = $2 AND pp.producto_id = $3 AND pr.activo = TRUE
         FOR UPDATE OF pr`,
        [tenantId, id, item.producto_id]
      );
      if (!productResult.rows.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, error: 'La compra contiene mercancía que no está asociada a este proveedor.' });
      }
      const product = productResult.rows[0];
      const inventoryResult = await client.query(
        `INSERT INTO inventario_tienda (tenant_id, tienda_id, producto_id, stock_actual, stock_minimo)
         VALUES ($1, $2, $3, $4, 5)
         ON CONFLICT (tienda_id, producto_id)
         DO UPDATE SET stock_actual = inventario_tienda.stock_actual + EXCLUDED.stock_actual,
                       actualizado_en = CURRENT_TIMESTAMP
         RETURNING stock_actual`,
        [tenantId, storeId, item.producto_id, item.cantidad]
      );
      await client.query(
        `INSERT INTO detalle_compra_proveedor
         (compra_id, producto_id, nombre_producto, codigo_sku, cantidad, costo_unitario, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [purchase.id, product.id, product.nombre, product.codigo_sku, item.cantidad, item.costo_unitario, item.subtotal]
      );
      await client.query(
        `UPDATE proveedor_productos SET costo_ultimo = $1, actualizado_en = CURRENT_TIMESTAMP
         WHERE tenant_id = $2 AND proveedor_id = $3 AND producto_id = $4`,
        [item.costo_unitario, tenantId, id, item.producto_id]
      );
      await client.query(
        `UPDATE productos SET costo = $1, actualizado_en = CURRENT_TIMESTAMP WHERE id = $2 AND tenant_id = $3`,
        [item.costo_unitario, item.producto_id, tenantId]
      );
      await client.query(
        `INSERT INTO movimientos_inventario (tenant_id, tienda_id, producto_id, usuario_id, tipo_movimiento, cantidad, stock_resultante, motivo)
         VALUES ($1, $2, $3, $4, 'ENTRADA', $5, $6, $7)`,
        [tenantId, storeId, item.producto_id, req.user.user_id, item.cantidad, inventoryResult.rows[0].stock_actual, `Compra a proveedor ${referencia?.trim() || purchase.id}`]
      );
    }

    if (paid > 0) {
      await client.query(
        `INSERT INTO pagos_compras_proveedor (tenant_id, compra_id, usuario_id, monto, metodo_pago)
         VALUES ($1, $2, $3, $4, $5)`,
        [tenantId, purchase.id, req.user.user_id, paid, metodo_pago]
      );
    }
    await client.query('COMMIT');
    res.status(201).json({ success: true, data: purchase });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error en registrarCompra [Fligo]:', error);
    res.status(500).json({ success: false, error: 'Error al registrar la compra del proveedor.' });
  } finally {
    client.release();
  }
};

exports.listarCompras = async (req, res) => {
  const { id } = req.params;
  if (!isUuid(id)) return res.status(400).json({ success: false, error: 'El identificador del proveedor no es válido.' });
  try {
    const result = await db.query(
      `SELECT cp.*,
        t.nombre AS nombre_tienda,
        COALESCE((SELECT json_agg(json_build_object(
          'nombre_producto', dc.nombre_producto, 'codigo_sku', dc.codigo_sku,
          'cantidad', dc.cantidad, 'costo_unitario', dc.costo_unitario, 'subtotal', dc.subtotal
        ) ORDER BY dc.nombre_producto) FROM detalle_compra_proveedor dc WHERE dc.compra_id = cp.id), '[]'::json) AS productos,
        COALESCE((SELECT json_agg(json_build_object(
          'monto', pg.monto, 'metodo_pago', pg.metodo_pago, 'creado_en', pg.creado_en
        ) ORDER BY pg.creado_en) FROM pagos_compras_proveedor pg WHERE pg.compra_id = cp.id), '[]'::json) AS pagos
       FROM compras_proveedor cp
       JOIN proveedores p ON p.id = cp.proveedor_id AND p.tenant_id = cp.tenant_id
       JOIN tiendas t ON t.id = cp.tienda_id AND t.tenant_id = cp.tenant_id
       WHERE cp.proveedor_id = $1 AND cp.tenant_id = $2
       ORDER BY cp.creado_en DESC LIMIT 100`,
      [id, req.user.tenant_id]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    console.error('Error en listarCompras [Fligo]:', error);
    res.status(500).json({ success: false, error: 'Error al consultar el historial de compras.' });
  }
};

exports.registrarPagoCompra = async (req, res) => {
  const { compraId } = req.params;
  const { monto, metodo_pago, notas } = req.body || {};
  const amountCents = cents(monto);
  if (!isUuid(compraId) || amountCents === null || amountCents === 0n || !metodosPago.has(metodo_pago)
    || (notas !== undefined && notas !== null && typeof notas !== 'string')) {
    return res.status(400).json({ success: false, error: 'Compra, monto y método de pago deben ser válidos.' });
  }
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const purchaseResult = await client.query(
      `SELECT id, saldo_pendiente FROM compras_proveedor
       WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [compraId, req.user.tenant_id]
    );
    if (!purchaseResult.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: 'Compra no encontrada.' });
    }
    const purchase = purchaseResult.rows[0];
    const balanceCents = cents(purchase.saldo_pendiente);
    if (amountCents > balanceCents) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, error: 'El abono no puede superar el saldo pendiente.' });
    }
    const remaining = Number(balanceCents - amountCents) / 100;
    await client.query(
      `INSERT INTO pagos_compras_proveedor (tenant_id, compra_id, usuario_id, monto, metodo_pago, notas)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [req.user.tenant_id, compraId, req.user.user_id, Number(amountCents) / 100, metodo_pago, notas?.trim() || null]
    );
    const updated = await client.query(
      `UPDATE compras_proveedor
       SET monto_pagado = monto_pagado + $1, saldo_pendiente = $2,
           estado_pago = CASE WHEN $2 = 0 THEN 'PAGADA' ELSE 'PENDIENTE' END
       WHERE id = $3 AND tenant_id = $4 RETURNING *`,
      [Number(amountCents) / 100, remaining, compraId, req.user.tenant_id]
    );
    await client.query('COMMIT');
    res.json({ success: true, data: updated.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error en registrarPagoCompra [Fligo]:', error);
    res.status(500).json({ success: false, error: 'Error al registrar el abono a la compra.' });
  } finally {
    client.release();
  }
};
