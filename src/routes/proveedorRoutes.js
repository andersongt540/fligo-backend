const express = require('express');
const router = express.Router();
const proveedorController = require('../controllers/proveedorController');
const { verificarToken, autorizarRoles } = require('../middlewares/authMiddleware');

router.use(verificarToken);

router.get('/', proveedorController.listarProveedores);
router.post('/', autorizarRoles('OWNER', 'MANAGER'), proveedorController.crearProveedor);
router.get('/:id', proveedorController.obtenerProveedor);
router.put('/:id', autorizarRoles('OWNER', 'MANAGER'), proveedorController.actualizarProveedor);
router.get('/:id/compras', proveedorController.listarCompras);
router.post('/:id/productos', autorizarRoles('OWNER', 'MANAGER'), proveedorController.crearProductoProveedor);
router.post('/:id/compras', autorizarRoles('OWNER', 'MANAGER'), proveedorController.registrarCompra);
router.post('/compras/:compraId/pagos', autorizarRoles('OWNER', 'MANAGER'), proveedorController.registrarPagoCompra);

module.exports = router;
