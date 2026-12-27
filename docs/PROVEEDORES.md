# Proveedores

El módulo permite registrar proveedores, asociar mercancía, consultar ventas y niveles de inventario por producto, registrar compras por sucursal y hacer seguimiento a saldos y abonos.

## Migración de Supabase

Antes de usar el módulo, abre el **SQL Editor** del proyecto de Supabase conectado al backend y ejecuta el contenido completo de `migrations/005_proveedores_compras.sql`. La migración crea las tablas e índices de proveedores, mercancía, compras y pagos. Se puede volver a ejecutar de forma segura.

Después de ejecutar el SQL, despliega o reinicia el backend y recarga el panel. Si la migración no se ejecuta, la API responderá con `42P01` porque todavía no existen las tablas del módulo.

## Compras

Las compras de contado quedan pagadas y registran el método de pago. Las compras a crédito mantienen saldo y una fecha de vencimiento opcional. Cada compra aumenta el inventario de la sucursal seleccionada y conserva el detalle para el historial. Los abonos reducen el saldo; al pagarse por completo, la compra cambia a pagada.

Los roles `OWNER`, `MANAGER` y `SUPERADMIN` pueden crear o editar proveedores, registrar mercancía, compras y abonos. Cada producto nuevo del inventario debe asociarse a un proveedor. Los productos asociados y el historial permanecen aislados por empresa.

## Importación masiva TXT

En el detalle de un proveedor se puede importar mercancía con un archivo UTF-8 separado por tabulaciones. En Inventario, la importación también solicita proveedor y sucursal; el stock inicial se registra en esa sucursal y queda trazado como movimiento de entrada. Ambos módulos ofrecen una plantilla TXT descargable.

La plantilla de mercancía usa las columnas `codigo_sku`, `nombre`, `categoria`, `codigo_barras`, `descripcion`, `precio_base`, `costo` y `codigo_proveedor`. La de inventario agrega `stock_inicial` y `stock_minimo`. Los encabezados deben conservarse; SKU, nombre y precio son obligatorios. Los montos aceptan punto o coma decimal, sin separador de miles. `codigo_proveedor` es la referencia de cada producto en el catálogo del proveedor, no su RIF; el proveedor seleccionado ya queda asociado automáticamente.

Cada archivo admite hasta 200 productos. La importación es transaccional: si una fila es inválida o algún SKU ya existe en la empresa, no se guarda ningún producto del archivo. La carga desde Proveedores crea mercancía asociada con stock en cero; la carga desde Inventario crea los productos y aplica el stock inicial indicado. No se requiere una migración adicional.
