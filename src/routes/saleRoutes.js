const router = require('express').Router();
const ctrl = require('../controllers/saleController');
const { protect } = require('../middleware/auth');

router.use(protect);
router.post('/checkout', ctrl.checkout);
router.get('/', ctrl.getSales);
router.get('/:id', ctrl.getSaleById);

module.exports = router;
