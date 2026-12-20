const router = require('express').Router();
const ctrl = require('../controllers/dashboardController');
const { protect, authorize } = require('../middleware/auth');

router.get('/summary', protect, authorize('ADMIN'), ctrl.getSummary);
router.get('/export', protect, authorize('ADMIN'), ctrl.exportExcel);

module.exports = router;