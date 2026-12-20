const router = require('express').Router();
const ctrl = require('../controllers/authController');
const { protect, authorize } = require('../middleware/auth');

router.post('/setup', ctrl.setupAdmin);
router.post('/login', ctrl.login);
router.get('/me', protect, ctrl.me);
router.get('/users', protect, authorize('ADMIN'), ctrl.listUsers);
router.post('/users', protect, authorize('ADMIN'), ctrl.createUser);
router.put('/users/:id', protect, authorize('ADMIN'), ctrl.updateUser);

module.exports = router;
