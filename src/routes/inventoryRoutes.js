const router = require('express').Router();
const ctrl = require('../controllers/inventoryController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect, authorize('ADMIN'));
router.post('/adjust', ctrl.adjustStock);
router.get('/movements', ctrl.getMovements);
router.get('/alerts', ctrl.getAlerts);

module.exports = router;
