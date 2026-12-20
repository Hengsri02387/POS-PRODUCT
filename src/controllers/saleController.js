const { getPool } = require('../../config/db');
const { uuid, HttpError, bad, sales, settings } = require('../store');

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
// Prices set in Khmer Riel are stored as exact USD fractions, so keep extra precision in sale maths.
const round6 = (n) => Math.round((n + Number.EPSILON) * 1e6) / 1e6;

exports.checkout = async (req, res, next) => {
  const { items, discountUSD = 0, paymentMethod, paymentCurrency = 'USD', amountPaid, idempotencyKey } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'Cart is empty.' });
  }
  if (!['CASH', 'QR', 'CARD'].includes(paymentMethod)) {
    return res.status(400).json({ success: false, message: 'Invalid payment method.' });
  }
  if (!['USD', 'KHR'].includes(paymentCurrency)) {
    return res.status(400).json({ success: false, message: 'Payment currency must be USD or KHR.' });
  }
  const discountValue = Number(discountUSD);
  if (!Number.isFinite(discountValue) || discountValue < 0) {
    return res.status(400).json({ success: false, message: 'Discount must be a valid non-negative amount.' });
  }

  try {
    // Avoid creating the same sale twice when the cashier double-clicks Charge.
    if (idempotencyKey) {
      const existing = await sales.byIdempotencyKey(String(idempotencyKey));
      if (existing) return res.json({ success: true, data: existing, duplicate: true });
    }
  } catch (err) {
    return next(err);
  }

  // Combine duplicate product rows so one product is decremented only once.
  const quantities = new Map();
  for (const item of items) {
    const qty = Number(item.quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      return res.status(400).json({ success: false, message: 'Item quantity must be a positive integer.' });
    }
    const key = String(item.productId || '');
    if (!key) return res.status(400).json({ success: false, message: 'Invalid product in cart.' });
    quantities.set(key, (quantities.get(key) || 0) + qty);
  }

  const conn = await getPool().getConnection();
  try {
    // One real database transaction: either the whole sale is saved (stock + invoice + log) or nothing is.
    await conn.beginTransaction();

    const cfg = await settings.get();
    const exchangeRate = cfg.exchangeRate || 4100;

    let subtotalUSD = 0;
    let totalCostUSD = 0;
    const lines = [];
    for (const [productId, qty] of quantities) {
      const [rows] = await conn.query("SELECT * FROM products WHERE id = ? AND status = 'ACTIVE' FOR UPDATE", [productId]);
      const product = rows[0];
      if (!product) throw new HttpError(404, 'One of the products in the cart no longer exists.');
      if (product.stock_quantity < qty) {
        throw bad(`Insufficient stock for ${product.name}. Available: ${product.stock_quantity}`);
      }
      const lineTotal = round6(product.selling_price * qty);
      const lineCost = round6(product.cost_price * qty);
      subtotalUSD = round6(subtotalUSD + lineTotal);
      totalCostUSD = round6(totalCostUSD + lineCost);
      lines.push({ product, qty, lineTotal });
    }

    if (discountValue > subtotalUSD) throw bad('Discount cannot be greater than the subtotal.');
    const safeDiscount = round6(discountValue);
    const totalUSD = round6(subtotalUSD - safeDiscount);
    const grossProfitUSD = round6(totalUSD - totalCostUSD);
    const expectedTotal = paymentCurrency === 'KHR' ? Math.round(totalUSD * exchangeRate) : round2(totalUSD);
    // CASH must be typed and cover the total. QR / CARD are settled for the exact total.
    const paid = paymentMethod === 'CASH' ? Number(amountPaid) : expectedTotal;
    if (!Number.isFinite(paid) || paid <= 0 || paid + 0.000001 < expectedTotal) {
      throw bad(`Insufficient payment. Required: ${expectedTotal} ${paymentCurrency}`);
    }
    const changeAmount = paymentCurrency === 'KHR' ? Math.round(paid - expectedTotal) : round2(paid - expectedTotal);

    const now = new Date();
    const saleId = uuid();
    const invoiceNumber = `INV-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

    await conn.query(
      `INSERT INTO sales (id, invoice_number, idempotency_key, cashier_id, subtotal_usd, discount_usd, total_usd, total_cost_usd, gross_profit_usd,
        exchange_rate, payment_currency, payment_method, amount_paid, change_amount, status, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [saleId, invoiceNumber, idempotencyKey ? String(idempotencyKey) : null, req.user._id, subtotalUSD, safeDiscount, totalUSD, totalCostUSD,
        grossProfitUSD, exchangeRate, paymentCurrency, paymentMethod, paid, changeAmount, 'COMPLETED', now, now]
    );

    let position = 0;
    for (const { product, qty, lineTotal } of lines) {
      const newQty = product.stock_quantity - qty;
      await conn.query('UPDATE products SET stock_quantity = ?, updated_at = ? WHERE id = ?', [newQty, now, product.id]);
      await conn.query(
        `INSERT INTO sale_items (id, sale_id, product_id, name, barcode, quantity, cost_price, unit_price, line_total, position)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [uuid(), saleId, product.id, product.name, product.barcode, qty, product.cost_price, product.selling_price, lineTotal, position++]
      );
      await conn.query(
        `INSERT INTO stock_movements (id, product_id, type, previous_quantity, adjustment_quantity, new_quantity, reason, user_id, reference, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [uuid(), product.id, 'SALE', product.stock_quantity, -qty, newQty, 'POS Checkout', req.user._id, invoiceNumber, now, now]
      );
    }

    await conn.commit();
    const sale = await sales.byId(saleId);
    return res.status(201).json({ success: true, data: sale });
  } catch (err) {
    try { await conn.rollback(); } catch { /* connection already closed */ }
    // Same idempotency key arrived twice at once: return the sale that won.
    if ((err.code === 'ER_DUP_ENTRY' || err.errno === 1062) && idempotencyKey) {
      try {
        const existing = await sales.byIdempotencyKey(String(idempotencyKey));
        if (existing) return res.json({ success: true, data: existing, duplicate: true });
      } catch { /* fall through */ }
    }
    next(err);
  } finally {
    conn.release();
  }
};

exports.getSales = async (req, res, next) => {
  try {
    const { invoice, method, currency, startDate, endDate } = req.query;
    const data = await sales.list({
      cashierId: req.user.role === 'CASHIER' ? req.user._id : undefined,
      invoice, method, currency, startDate, endDate, limit: 300
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

exports.getSaleById = async (req, res, next) => {
  try {
    const sale = await sales.byId(req.params.id);
    if (!sale) return res.status(404).json({ success: false, message: 'Sale not found.' });
    res.json({ success: true, data: sale });
  } catch (err) {
    next(err);
  }
};