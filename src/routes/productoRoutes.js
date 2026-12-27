const express = require('express');
const router = express.Router();
const productoController = require('../controllers/productoController');
const { verificarToken, autorizarRoles } = require('../middlewares/authMiddleware');

router.use(verificarToken);

router.post('/importar', autorizarRoles('OWNER', 'MANAGER', 'SUPERADMIN'), productoController.importarProductos);
router.post('/', autorizarRoles('OWNER', 'MANAGER', 'SUPERADMIN'), productoController.crearProducto);
router.get('/', productoController.obtenerProductos);
router.post('/inventario/ajustar', autorizarRoles('OWNER', 'MANAGER', 'SUPERADMIN'), productoController.ajustarInventario);
router.put('/:id', autorizarRoles('OWNER', 'MANAGER', 'SUPERADMIN'), productoController.actualizarProducto);
router.delete('/:id', autorizarRoles('OWNER', 'MANAGER', 'SUPERADMIN'), productoController.eliminarProducto);

module.exports = router;
