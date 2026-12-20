const router = require('express').Router();
const ctrl = require('../controllers/settingsController');
const { protect, authorize } = require('../middleware/auth');

router.get('/', protect, ctrl.getSettings);
router.put('/', protect, authorize('ADMIN'), ctrl.updateSettings);

module.exports = router;
