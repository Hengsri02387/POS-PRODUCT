const router = require('express').Router();
const ctrl = require('../controllers/productController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect);
router.get('/', ctrl.getProducts);
router.get('/export/csv', authorize('ADMIN'), ctrl.exportCSV);
router.get('/barcode/:barcode', ctrl.getProductByBarcode);
router.post('/', authorize('ADMIN'), ctrl.createProduct);
router.put('/:id', authorize('ADMIN'), ctrl.updateProduct);
router.delete('/:id', authorize('ADMIN'), ctrl.archiveProduct);

module.exports = router;
