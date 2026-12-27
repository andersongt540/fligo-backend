const db = require('../config/db');
const PDFDocument = require('pdfkit');
const { BUSINESS_TIME_ZONE, getBusinessDate, resolveReportPeriod } = require('../utils/reportPeriod');

const REPORT_PERIOD_NAMES = { day: 'Día', week: 'Semana', month: 'Mes', year: 'Año' };

function utcNaiveBusinessDate(parameterIndex) {
  return `(($${parameterIndex}::date::timestamp AT TIME ZONE '${BUSINESS_TIME_ZONE}') AT TIME ZONE 'UTC')`;
}

function formatReportDate(value) {
  return new Intl.DateTimeFormat('es-VE', { timeZone: 'UTC', dateStyle: 'long' })
    .format(new Date(`${value}T00:00:00.000Z`));
}

function reportDateRangeLabel(range) {
  const lastDay = new Date(`${range.endDate}T00:00:00.000Z`);
  lastDay.setUTCDate(lastDay.getUTCDate() - 1);
  const start = formatReportDate(range.startDate);
  const end = formatReportDate(lastDay.toISOString().slice(0, 10));
  return start === end ? start : `${start} - ${end}`;
}

function formatSaleDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Fecha no disponible'
    : new Intl.DateTimeFormat('es-VE', {
      timeZone: BUSINESS_TIME_ZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(date);
}

function formatUsd(value) {
  return `$${Number(value || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function printableText(value, maxLength) {
  const text = String(value ?? '');
  return text.length > maxLength ? `${text.slice(0, maxLength - 3)}...` : text;
}

function writeProductSalesPdf(res, { rows, period, range, sku, category }) {
  const document = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
  document.on('error', error => {
    console.error('Error generando reporte PDF de productos [Fligo]:', error);
    if (res.headersSent) res.destroy(error);
    else res.status(500).json({ success: false, error: 'No se pudo generar el PDF de productos vendidos.' });
  });
  document.pipe(res);

  const columns = [
    { label: 'Fecha', width: 78, maxLength: 14 },
    { label: 'Venta', width: 57, maxLength: 10 },
    { label: 'SKU', width: 78, maxLength: 15 },
    { label: 'Producto', width: 206, maxLength: 43 },
    { label: 'Categoría', width: 125, maxLength: 25 },
    { label: 'Cant.', width: 43, maxLength: 8, align: 'right' },
    { label: 'Precio unitario', width: 91, maxLength: 16, align: 'right' },
    { label: 'Subtotal', width: 91, maxLength: 16, align: 'right' }
  ];
  const contentWidth = document.page.width - document.page.margins.left - document.page.margins.right;
  const tableWidth = columns.reduce((total, column) => total + column.width, 0);
  const tableX = document.page.margins.left + Math.max((contentWidth - tableWidth) / 2, 0);
  const rowHeight = 23;

  function drawTableHeader() {
    const y = document.y;
    document.save().fillColor('#f0edfb').rect(tableX, y, tableWidth, 20).fill().restore();
    let x = tableX;
    document.font('Helvetica-Bold').fontSize(8).fillColor('#4a4564');
    for (const column of columns) {
      document.text(column.label, x + 4, y + 6, { width: column.width - 8, lineBreak: false, align: column.align || 'left' });
      x += column.width;
    }
    document.y = y + 25;
  }

  function drawPageHeading(includeSummary = true) {
    document.font('Helvetica-Bold').fontSize(17).fillColor('#302b47')
      .text('Reporte de productos vendidos');
    document.font('Helvetica').fontSize(9).fillColor('#69697b')
      .text(`${REPORT_PERIOD_NAMES[period]}: ${reportDateRangeLabel(range)}`);
    document.text(`SKU: ${sku || 'Todos'}    Categoría: ${category || 'Todas'}`);
    if (includeSummary) {
      const salesCount = new Set(rows.map(row => row.venta_id)).size;
      const units = rows.reduce((total, row) => total + Number(row.cantidad || 0), 0);
      const subtotal = rows.reduce((total, row) => total + Number(row.subtotal || 0), 0);
      document.moveDown(0.5);
      document.font('Helvetica-Bold').fontSize(9).fillColor('#39364f')
        .text(`Ventas: ${salesCount}    Líneas: ${rows.length}    Unidades: ${units}    Subtotal de artículos: ${formatUsd(subtotal)}`);
    }
    document.moveDown(0.8);
    drawTableHeader();
  }

  document.font('Helvetica');
  drawPageHeading();

  if (!rows.length) {
    document.fontSize(10).fillColor('#777789')
      .text('No se encontraron productos vendidos con estos filtros.');
  } else {
    rows.forEach((row, index) => {
      if (document.y + rowHeight > document.page.height - document.page.margins.bottom) {
        document.addPage();
        drawPageHeading(false);
      }
      const y = document.y;
      if (index % 2 === 1) {
        document.save().fillColor('#faf9fd').rect(tableX, y, tableWidth, rowHeight).fill().restore();
      }
      const values = [
        formatSaleDate(row.creado_en),
        String(row.venta_id).slice(0, 8).toUpperCase(),
        row.codigo_sku || '-',
        row.nombre_producto || 'Producto eliminado',
        row.categoria || '-',
        Number(row.cantidad || 0).toLocaleString('es-VE'),
        formatUsd(row.precio_unitario),
        formatUsd(row.subtotal)
      ];
      let x = tableX;
      document.font('Helvetica').fontSize(7).fillColor('#3f4050');
      values.forEach((value, columnIndex) => {
        const column = columns[columnIndex];
        document.text(printableText(value, column.maxLength), x + 4, y + 7, {
          width: column.width - 8,
          lineBreak: false,
          align: column.align || 'left'
        });
        x += column.width;
      });
      document.y = y + rowHeight;
    });
  }

  document.end();
}

// 1. Dashboard de Métricas Generales (Móvil / Web)
exports.obtenerDashboardSummary = async (req, res) => {
  const tenant_id = req.user.tenant_id;
  const { tienda_id, fecha_inicio, fecha_fin } = req.query;

  // Filtrado por tienda si el usuario es un empleado con tienda fija
  const targetTiendaId = (req.user.rol === 'EMPLOYEE' && req.user.tienda_id)
    ? req.user.tienda_id
    : (tienda_id || req.user.tienda_id);

  let params = [tenant_id];
  let conditions = ["v.tenant_id = $1", "v.estado = 'COMPLETADA'"];

  if (targetTiendaId) {
    params.push(targetTiendaId);
    conditions.push(`v.tienda_id = $${params.length}`);
  }

  if (fecha_inicio) {
    params.push(fecha_inicio);
    conditions.push(`v.creado_en >= $${params.length}`);
  }

  if (fecha_fin) {
    params.push(fecha_fin);
    conditions.push(`v.creado_en <= $${params.length}`);
  }

  const whereClause = conditions.join(' AND ');
  const today = getBusinessDate();
  const todayRange = resolveReportPeriod('day', today);
  const monthRange = resolveReportPeriod('month', today);

  const metricParams = [tenant_id];
  const metricConditions = ['v.tenant_id = $1', "v.estado = 'COMPLETADA'"];
  if (targetTiendaId) {
    metricParams.push(targetTiendaId);
    metricConditions.push(`v.tienda_id = $${metricParams.length}`);
  }
  const monthStartIndex = metricParams.push(monthRange.startDate);
  const monthEndIndex = metricParams.push(monthRange.endDate);
  const todayStartIndex = metricParams.push(todayRange.startDate);
  const todayEndIndex = metricParams.push(todayRange.endDate);

  try {
    // Consulta 1: Totales de Ventas, Ticket Promedio y Cantidad de Transacciones
    const ventasQuery = `
      SELECT 
        COALESCE(SUM(v.total), 0) as total_ventas,
        COALESCE(COUNT(v.id), 0) as cantidad_ventas,
        COALESCE(AVG(v.total), 0) as ticket_promedio
      FROM ventas v
      WHERE ${whereClause}
    `;

    // Consulta 2: Top 5 Productos más Vendidos
    const topProductosQuery = `
      SELECT 
        p.id,
        p.nombre,
        p.codigo_sku,
        SUM(dv.cantidad) as total_unidades_vendidas,
        SUM(dv.subtotal) as total_recaudado
      FROM detalle_venta dv
      JOIN ventas v ON dv.venta_id = v.id
      JOIN productos p ON dv.producto_id = p.id AND p.tenant_id = v.tenant_id
      WHERE ${whereClause}
      GROUP BY p.id, p.nombre, p.codigo_sku
      ORDER BY total_unidades_vendidas DESC
      LIMIT 5
    `;

    // Consulta 3: Total de Clientes Activos de la Empresa
    const totalClientesQuery = `
      SELECT COUNT(id) as total_clientes 
      FROM clientes 
      WHERE tenant_id = $1 AND activo = TRUE
    `;

    const periodMetricsQuery = `
      SELECT
        COALESCE(SUM(v.total), 0) AS ventas_mes,
        COUNT(v.id)::integer AS cantidad_ventas_mes,
        COALESCE(SUM(v.total) FILTER (
          WHERE v.creado_en >= ${utcNaiveBusinessDate(todayStartIndex)}
            AND v.creado_en < ${utcNaiveBusinessDate(todayEndIndex)}
        ), 0) AS ventas_hoy,
        (COUNT(v.id) FILTER (
          WHERE v.creado_en >= ${utcNaiveBusinessDate(todayStartIndex)}
            AND v.creado_en < ${utcNaiveBusinessDate(todayEndIndex)}
        ))::integer AS cantidad_ventas_hoy
      FROM ventas v
      WHERE ${metricConditions.join(' AND ')}
        AND v.creado_en >= ${utcNaiveBusinessDate(monthStartIndex)}
        AND v.creado_en < ${utcNaiveBusinessDate(monthEndIndex)}
    `;

    const debtParams = [tenant_id];
    const debtConditions = ['tenant_id = $1', "estado = 'COMPLETADA'", "estado_pago = 'PENDIENTE'", 'saldo_pendiente > 0'];
    if (targetTiendaId) {
      debtParams.push(targetTiendaId);
      debtConditions.push(`tienda_id = $${debtParams.length}`);
    }
    const activeDebtsQuery = `
      SELECT COALESCE(SUM(saldo_pendiente), 0) AS deudas_activas
      FROM ventas
      WHERE ${debtConditions.join(' AND ')}
    `;

    const [ventasRes, topProdRes, clientesRes, periodMetricsRes, activeDebtsRes] = await Promise.all([
      db.query(ventasQuery, params),
      db.query(topProductosQuery, params),
      db.query(totalClientesQuery, [tenant_id]),
      db.query(periodMetricsQuery, metricParams),
      db.query(activeDebtsQuery, debtParams)
    ]);

    const kpis = ventasRes.rows[0];
    const periodMetrics = periodMetricsRes.rows[0];

    res.json({
      success: true,
      data: {
        kpis: {
          total_ventas: parseFloat(kpis.total_ventas),
          cantidad_ventas: parseInt(kpis.cantidad_ventas),
          ticket_promedio: parseFloat(kpis.ticket_promedio),
          total_clientes: parseInt(clientesRes.rows[0].total_clientes),
          ventas_hoy: Number(periodMetrics.ventas_hoy),
          cantidad_ventas_hoy: Number(periodMetrics.cantidad_ventas_hoy),
          ventas_mes: Number(periodMetrics.ventas_mes),
          cantidad_ventas_mes: Number(periodMetrics.cantidad_ventas_mes),
          deudas_activas: Number(activeDebtsRes.rows[0].deudas_activas)
        },
        top_productos: topProdRes.rows
      }
    });

  } catch (error) {
    console.error('Error en obtenerDashboardSummary [Fligo]:', error);
    res.status(500).json({ success: false, error: 'Error al generar métricas del dashboard.' });
  }
};

// 2. Comparativo de Ventas por Tienda (Solo OWNER / MANAGER)
exports.obtenerVentasPorTienda = async (req, res) => {
  const tenant_id = req.user.tenant_id;
  const { fecha_inicio, fecha_fin } = req.query;

  let params = [tenant_id];
  let conditions = ["t.tenant_id = $1", "t.activa = TRUE"];

  let fechaWhere = "v.estado = 'COMPLETADA'";
  if (fecha_inicio) {
    params.push(fecha_inicio);
    fechaWhere += ` AND v.creado_en >= $${params.length}`;
  }
  if (fecha_fin) {
    params.push(fecha_fin);
    fechaWhere += ` AND v.creado_en <= $${params.length}`;
  }

  try {
    const query = `
      SELECT 
        t.id as tienda_id,
        t.nombre as nombre_tienda,
        COALESCE(SUM(v.total), 0) as total_ventas,
        COALESCE(COUNT(v.id), 0) as cantidad_ventas
      FROM tiendas t
      LEFT JOIN ventas v ON t.id = v.tienda_id AND v.tenant_id = t.tenant_id AND ${fechaWhere}
      WHERE ${conditions.join(' AND ')}
      GROUP BY t.id, t.nombre
      ORDER BY total_ventas DESC
    `;

    const result = await db.query(query, params);

    res.json({
      success: true,
      data: result.rows
    });

  } catch (error) {
    console.error('Error en obtenerVentasPorTienda [Fligo]:', error);
    res.status(500).json({ success: false, error: 'Error al generar reporte por tiendas.' });
  }
};

// 3. Ranking y Desempeño de Vendedores
exports.obtenerRankingVendedores = async (req, res) => {
  const tenant_id = req.user.tenant_id;
  const { tienda_id, fecha_inicio, fecha_fin } = req.query;

  let params = [tenant_id];
  let conditions = ["v.tenant_id = $1", "v.estado = 'COMPLETADA'"];

  if (tienda_id) {
    params.push(tienda_id);
    conditions.push(`v.tienda_id = $${params.length}`);
  }

  if (fecha_inicio) {
    params.push(fecha_inicio);
    conditions.push(`v.creado_en >= $${params.length}`);
  }

  if (fecha_fin) {
    params.push(fecha_fin);
    conditions.push(`v.creado_en <= $${params.length}`);
  }

  try {
    const query = `
      SELECT 
        u.id as usuario_id,
        u.nombre as nombre_vendedor,
        t.nombre as nombre_tienda,
        COALESCE(SUM(v.total), 0) as total_vendido,
        COALESCE(COUNT(v.id), 0) as cantidad_ventas
      FROM usuarios u
      JOIN ventas v ON u.id = v.usuario_id AND u.tenant_id = v.tenant_id
      LEFT JOIN tiendas t ON v.tienda_id = t.id AND t.tenant_id = v.tenant_id
      WHERE ${conditions.join(' AND ')}
      GROUP BY u.id, u.nombre, t.nombre
      ORDER BY total_vendido DESC
    `;

    const result = await db.query(query, params);

    res.json({
      success: true,
      data: result.rows
    });

  } catch (error) {
    console.error('Error en obtenerRankingVendedores [Fligo]:', error);
    res.status(500).json({ success: false, error: 'Error al generar ranking de vendedores.' });
  }
};

exports.obtenerProductosVendidosPdf = async (req, res) => {
  const period = req.query.periodo || 'day';
  const selectedDate = req.query.fecha || getBusinessDate();
  const range = resolveReportPeriod(period, selectedDate);
  if (!range) {
    return res.status(400).json({
      success: false,
      error: 'Selecciona un período válido y una fecha con formato AAAA-MM-DD.'
    });
  }

  const sku = req.query.sku === undefined ? '' : typeof req.query.sku === 'string' ? req.query.sku.trim() : null;
  const category = req.query.categoria === undefined
    ? ''
    : typeof req.query.categoria === 'string'
      ? req.query.categoria.trim()
      : null;
  if (sku === null || sku.length > 50 || category === null || category.length > 80) {
    return res.status(400).json({ success: false, error: 'El SKU o la categoría superan la longitud permitida.' });
  }

  const tenant_id = req.user.tenant_id;
  const targetTiendaId = (req.user.rol === 'EMPLOYEE' && req.user.tienda_id)
    ? req.user.tienda_id
    : (req.query.tienda_id || req.user.tienda_id);
  const params = [tenant_id];
  const conditions = ['v.tenant_id = $1', "v.estado = 'COMPLETADA'"];

  if (targetTiendaId) {
    params.push(targetTiendaId);
    conditions.push(`v.tienda_id = $${params.length}`);
  }

  const startIndex = params.push(range.startDate);
  const endIndex = params.push(range.endDate);
  conditions.push(`v.creado_en >= ${utcNaiveBusinessDate(startIndex)}`);
  conditions.push(`v.creado_en < ${utcNaiveBusinessDate(endIndex)}`);

  if (sku) {
    params.push(`%${sku}%`);
    conditions.push(`p.codigo_sku ILIKE $${params.length}`);
  }
  if (category) {
    params.push(`%${category}%`);
    conditions.push(`p.categoria ILIKE $${params.length}`);
  }

  try {
    const result = await db.query(
      `SELECT v.id AS venta_id, v.creado_en, dv.cantidad, dv.precio_unitario, dv.subtotal,
              COALESCE(p.codigo_sku, '-') AS codigo_sku,
              COALESCE(p.nombre, 'Producto eliminado') AS nombre_producto,
              COALESCE(p.categoria, '-') AS categoria
       FROM ventas v
       JOIN detalle_venta dv ON dv.venta_id = v.id
       LEFT JOIN productos p ON p.id = dv.producto_id AND p.tenant_id = v.tenant_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY v.creado_en ASC, v.id ASC, p.nombre ASC`,
      params
    );

    const lastDate = new Date(`${range.endDate}T00:00:00.000Z`);
    lastDate.setUTCDate(lastDate.getUTCDate() - 1);
    const filename = `reporte-productos-${period}-${range.startDate}-${lastDate.toISOString().slice(0, 10)}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    writeProductSalesPdf(res, { rows: result.rows, period, range, sku, category });
  } catch (error) {
    console.error('Error en obtenerProductosVendidosPdf [Fligo]:', error);
    if (res.headersSent) return res.destroy(error);
    return res.status(500).json({ success: false, error: 'No se pudo generar el PDF de productos vendidos.' });
  }
};