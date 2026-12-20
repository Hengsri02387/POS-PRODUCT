const router = require('express').Router();
const ctrl = require('../controllers/authController');
const { protect, authorize } = require('../middleware/auth');

// Strict limit for login/setup: max 8 attempts per IP every 15 minutes
const attempts = new Map();
setInterval(() => {
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [k, v] of attempts) if (v.start < cutoff) attempts.delete(k);
}, 5 * 60 * 1000).unref();
const loginLimiter = (req, res, next) => {
  const now = Date.now();
  const key = req.ip;
  let e = attempts.get(key);
  if (!e || now - e.start > 15 * 60 * 1000) e = { start: now, count: 0 };
  e.count += 1;
  attempts.set(key, e);
  if (e.count > 8) {
    return res.status(429).json({ success: false, message: 'Too many login attempts. Try again in 15 minutes.' });
  }
  next();
};

router.post('/setup', loginLimiter, ctrl.setupAdmin);
router.post('/login', loginLimiter, ctrl.login);
router.get('/me', protect, ctrl.me);
router.get('/users', protect, authorize('ADMIN'), ctrl.listUsers);
router.post('/users', protect, authorize('ADMIN'), ctrl.createUser);
router.put('/users/:id', protect, authorize('ADMIN'), ctrl.updateUser);

module.exports = router;