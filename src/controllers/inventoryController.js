const { getPool } = require('../../config/db');
const { uuid, q, bad, HttpError, products, mapProduct } = require('../store');

exports.adjustStock = async (req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    const { productId, type, quantity, reason } = req.body;
    const qty = Number(quantity);
    if (!productId || !type || !Number.isFinite(qty) || qty < 0 || (type !== 'ADJUSTMENT' && qty === 0) || !String(reason || '').trim()) {
      throw bad('Valid product, type, positive quantity, and reason are required.');
    }
    if (!['STOCK_IN', 'STOCK_OUT', 'DAMAGED', 'ADJUSTMENT'].includes(type)) throw bad('Invalid adjustment type.');
    if (!Number.isInteger(qty)) throw bad('Quantity must be a whole number.');

    await conn.beginTransaction();
    // Lock the row so two people cannot change the same stock at once.
    const [rows] = await conn.query('SELECT * FROM products WHERE id = ? FOR UPDATE', [productId]);
    if (!rows[0]) throw new HttpError(404, 'Product not found.');
    const prev = rows[0].stock_quantity;
    let delta;
    if (type === 'STOCK_IN') delta = qty;
    else if (type === 'ADJUSTMENT') delta = qty - prev;
    else delta = -qty;
    const nextQty = prev + delta;
    if (nextQty < 0) throw bad(`Insufficient stock. Current stock: ${prev}`);

    const now = new Date();
    await conn.query('UPDATE products SET stock_quantity = ?, updated_at = ? WHERE id = ?', [nextQty, now, productId]);
    const movementId = uuid();
    const cleanReason = String(reason).trim().slice(0, 300);
    await conn.query(
      `INSERT INTO stock_movements (id, product_id, type, previous_quantity, adjustment_quantity, new_quantity, reason, user_id, reference, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [movementId, productId, type, prev, delta, nextQty, cleanReason, req.user._id, null, now, now]
    );
    await conn.commit();

    res.json({
      success: true,
      data: {
        product: await products.byId(productId),
        movement: { _id: movementId, product: productId, type, previousQuantity: prev, adjustmentQuantity: delta, newQuantity: nextQty, reason: cleanReason, user: req.user._id, createdAt: now }
      }
    });
  } catch (err) {
    try { await conn.rollback(); } catch { /* ignore */ }
    next(err);
  } finally {
    conn.release();
  }
};

exports.getMovements = async (req, res, next) => {
  try {
    const params = [];
    let where = '';
    if (req.query.productId) { where = 'WHERE m.product_id = ?'; params.push(req.query.productId); }
    const rows = await q(
      `SELECT m.*, p.name AS p_name, p.sku AS p_sku, p.barcode AS p_barcode, u.name AS u_name, u.username AS u_username
       FROM stock_movements m
       LEFT JOIN products p ON p.id = m.product_id
       LEFT JOIN users u ON u.id = m.user_id
       ${where} ORDER BY m.created_at DESC LIMIT 200`, params);
    const data = rows.map(r => ({
      _id: r.id,
      product: r.p_name === null ? null : { _id: r.product_id, name: r.p_name, sku: r.p_sku, barcode: r.p_barcode },
      type: r.type,
      previousQuantity: r.previous_quantity,
      adjustmentQuantity: r.adjustment_quantity,
      newQuantity: r.new_quantity,
      reason: r.reason,
      user: r.u_name === null ? null : { _id: r.user_id, name: r.u_name, username: r.u_username },
      reference: r.reference || undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getAlerts = async (req, res, next) => {
  try {
    const list = await products.list({ status: 'ACTIVE' });
    const lowStock = list.filter(p => p.stockQuantity > 0 && p.stockQuantity <= p.lowStockThreshold);
    const outOfStock = list.filter(p => p.stockQuantity === 0);
    const totalValuation = list.reduce((sum, p) => sum + p.stockQuantity * p.costPrice, 0);
    res.json({ success: true, data: { lowStock, outOfStock, totalValuation } });
  } catch (err) {
    next(err);
  }
};
