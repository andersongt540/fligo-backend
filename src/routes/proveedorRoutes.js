const express = require('express');
const router = express.Router();
const proveedorController = require('../controllers/proveedorController');
const { verificarToken, autorizarRoles } = require('../middlewares/authMiddleware');

router.use(verificarToken);

router.get('/', proveedorController.listarProveedores);
router.post('/', autorizarRoles('OWNER', 'MANAGER', 'SUPERADMIN'), proveedorController.crearProveedor);
router.get('/:id', proveedorController.obtenerProveedor);
router.put('/:id', autorizarRoles('OWNER', 'MANAGER', 'SUPERADMIN'), proveedorController.actualizarProveedor);
router.get('/:id/compras', proveedorController.listarCompras);
router.post('/:id/productos', autorizarRoles('OWNER', 'MANAGER', 'SUPERADMIN'), proveedorController.crearProductoProveedor);
router.post('/:id/productos/importar', autorizarRoles('OWNER', 'MANAGER', 'SUPERADMIN'), proveedorController.importarProductosProveedor);
router.post('/:id/compras', autorizarRoles('OWNER', 'MANAGER', 'SUPERADMIN'), proveedorController.registrarCompra);
router.post('/compras/:compraId/pagos', autorizarRoles('OWNER', 'MANAGER', 'SUPERADMIN'), proveedorController.registrarPagoCompra);

module.exports = router;
