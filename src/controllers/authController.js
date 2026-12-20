const jwt = require('jsonwebtoken');
const { users } = require('../store');

const signToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '12h' });

exports.login = async (req, res, next) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Username and password are required.' });
    }
    const user = await users.byUsernameWithPassword(String(username).toLowerCase().trim());
    if (!user || !(await users.checkPassword(String(password), user.password))) {
      return res.status(401).json({ success: false, message: 'Invalid credentials.' });
    }
    if (!user.isActive) {
      return res.status(403).json({ success: false, message: 'Account is deactivated.' });
    }
    res.json({
      success: true,
      token: signToken(user._id),
      user: { id: user._id, name: user.name, username: user.username, role: user.role }
    });
  } catch (err) {
    next(err);
  }
};

exports.me = (req, res) => {
  res.json({ success: true, user: req.user });
};

// One-time bootstrap if no users exist yet
exports.setupAdmin = async (req, res, next) => {
  try {
    if ((await users.count()) > 0) {
      return res.status(403).json({ success: false, message: 'Setup already completed.' });
    }
    const { name, username, password, email } = req.body;
    const admin = await users.create({ name, username, email, password, role: 'ADMIN' });
    res.status(201).json({
      success: true,
      token: signToken(admin._id),
      user: { id: admin._id, name: admin.name, username: admin.username, role: admin.role }
    });
  } catch (err) {
    next(err);
  }
};

exports.listUsers = async (req, res, next) => {
  try {
    res.json({ success: true, data: await users.list() });
  } catch (err) {
    next(err);
  }
};

exports.createUser = async (req, res, next) => {
  try {
    const { name, username, email, password, role } = req.body;
    const user = await users.create({ name, username, email, password, role: role || 'CASHIER' });
    res.status(201).json({
      success: true,
      data: { _id: user._id, name: user.name, username: user.username, role: user.role, isActive: user.isActive }
    });
  } catch (err) {
    next(err);
  }
};

exports.updateUser = async (req, res, next) => {
  try {
    if (String(req.params.id) === String(req.user._id) && (req.body.isActive === false || (req.body.role !== undefined && req.body.role !== 'ADMIN'))) {
      return res.status(400).json({ success: false, message: 'You cannot deactivate or demote your own account.' });
    }
    const { name, role, isActive, password } = req.body;
    const user = await users.update(req.params.id, { name, role, isActive, password });
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
    res.json({
      success: true,
      data: { _id: user._id, name: user.name, username: user.username, role: user.role, isActive: user.isActive }
    });
  } catch (err) {
    next(err);
  }
};