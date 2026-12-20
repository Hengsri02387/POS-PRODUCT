const { settings } = require('../store');

exports.getSettings = async (req, res, next) => {
  try {
    res.json({ success: true, data: await settings.get() });
  } catch (err) {
    next(err);
  }
};

exports.updateSettings = async (req, res, next) => {
  try {
    res.json({ success: true, data: await settings.update(req.body || {}) });
  } catch (err) {
    next(err);
  }
};
