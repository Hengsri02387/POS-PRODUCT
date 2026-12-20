// Turns a MySQL/TiDB duplicate-key error into a friendly message.
const duplicateField = (err) => {
  const m = /for key '(?:[\w$]+\.)?([\w$]+)'/.exec(err.sqlMessage || err.message || '');
  const key = m ? m[1] : '';
  const part = key.replace(/^uq_[a-z]+_/, '');
  return { idem: 'idempotencyKey', invoice: 'invoice number' }[part] || part || 'field';
};

module.exports = (err, req, res, next) => {
  if (err.code === 'ER_DUP_ENTRY' || err.errno === 1062) {
    return res.status(409).json({
      success: false,
      message: `Duplicate value for ${duplicateField(err)}. Please use a unique value.`
    });
  }

  const status = err.statusCode || 500;
  if (status >= 500) console.error('[API ERROR]', err);

  res.status(status).json({
    success: false,
    message: err.expose || status < 500 ? err.message : 'Internal server error.'
  });
};
