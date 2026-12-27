CREATE TABLE IF NOT EXISTS proveedores (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    nombre VARCHAR(150) NOT NULL,
    rif VARCHAR(50),
    email VARCHAR(120),
    telefono VARCHAR(30),
    direccion TEXT,
    notas TEXT,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT unique_proveedor_rif_per_tenant UNIQUE (tenant_id, rif)
);

CREATE TABLE IF NOT EXISTS proveedor_productos (
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    proveedor_id UUID NOT NULL REFERENCES proveedores(id) ON DELETE CASCADE,
    producto_id UUID NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    codigo_proveedor VARCHAR(80),
    costo_ultimo DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (proveedor_id, producto_id)
);

CREATE TABLE IF NOT EXISTS compras_proveedor (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    tienda_id UUID NOT NULL REFERENCES tiendas(id),
    proveedor_id UUID NOT NULL REFERENCES proveedores(id),
    usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    referencia VARCHAR(100),
    modalidad VARCHAR(20) NOT NULL,
    subtotal DECIMAL(12, 2) NOT NULL,
    monto_pagado DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    saldo_pendiente DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    estado_pago VARCHAR(20) NOT NULL,
    fecha_vencimiento DATE,
    notas TEXT,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT check_compra_proveedor_montos CHECK (
      subtotal >= 0 AND monto_pagado >= 0 AND saldo_pendiente >= 0
      AND monto_pagado + saldo_pendiente = subtotal
    ),
    CONSTRAINT check_compra_proveedor_estado CHECK (estado_pago IN ('PAGADA', 'PENDIENTE')),
    CONSTRAINT check_compra_proveedor_modalidad CHECK (modalidad IN ('CONTADO', 'CREDITO'))
);

CREATE TABLE IF NOT EXISTS detalle_compra_proveedor (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    compra_id UUID NOT NULL REFERENCES compras_proveedor(id) ON DELETE CASCADE,
    producto_id UUID REFERENCES productos(id) ON DELETE SET NULL,
    nombre_producto VARCHAR(150) NOT NULL,
    codigo_sku VARCHAR(50),
    cantidad INT NOT NULL CHECK (cantidad > 0),
    costo_unitario DECIMAL(12, 2) NOT NULL CHECK (costo_unitario >= 0),
    subtotal DECIMAL(12, 2) NOT NULL CHECK (subtotal >= 0)
);

CREATE TABLE IF NOT EXISTS pagos_compras_proveedor (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    compra_id UUID NOT NULL REFERENCES compras_proveedor(id) ON DELETE CASCADE,
    usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    monto DECIMAL(12, 2) NOT NULL CHECK (monto > 0),
    metodo_pago VARCHAR(30) NOT NULL,
    notas TEXT,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_proveedores_tenant
    ON proveedores (tenant_id, activo, nombre);
CREATE INDEX IF NOT EXISTS idx_proveedor_productos_tenant
    ON proveedor_productos (tenant_id, proveedor_id);
CREATE INDEX IF NOT EXISTS idx_compras_proveedor_tenant_fecha
    ON compras_proveedor (tenant_id, proveedor_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_compras_proveedor_pendientes
    ON compras_proveedor (tenant_id, fecha_vencimiento)
    WHERE estado_pago = 'PENDIENTE';
CREATE INDEX IF NOT EXISTS idx_pagos_compras_proveedor_compra
    ON pagos_compras_proveedor (compra_id, creado_en DESC);
