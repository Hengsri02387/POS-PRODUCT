// Data access layer for TiDB / MySQL. Keeps the same JSON shapes the frontend already uses
// (_id, createdAt, nested items, populated cashier/user/product).
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { getPool } = require('../config/db');

const uuid = () => crypto.randomUUID();
const q = (sql, params) => getPool().query(sql, params).then(([rows]) => rows);

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
    this.expose = true;
  }
}
const bad = (msg) => new HttpError(400, msg);

const likeEscape = (s) => String(s).replace(/[\\%_]/g, '\\$&');

/* ---------------- Products ---------------- */
const mapProduct = (r) => r && ({
  _id: r.id,
  name: r.name,
  sku: r.sku,
  barcode: r.barcode,
  category: r.category,
  costPrice: r.cost_price,
  sellingPrice: r.selling_price,
  stockQuantity: r.stock_quantity,
  unit: r.unit,
  lowStockThreshold: r.low_stock_threshold,
  image: r.image || '',
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at
});

const num = (v, label, { min = 0, int = false } = {}) => {
  const n = Number(v);
  if (v === '' || v === null || v === undefined || !Number.isFinite(n)) throw bad(`${label} must be a valid number.`);
  if (n < min) throw bad(`${label} cannot be less than ${min}.`);
  if (int && !Number.isInteger(n)) throw bad(`${label} must be a whole number.`);
  return n;
};
const str = (v, label, { max = 255, required = false } = {}) => {
  const s = v === undefined || v === null ? '' : String(v).trim();
  if (required && !s) throw bad(`${label} is required.`);
  if (s.length > max) throw bad(`${label} is too long (max ${max} characters).`);
  return s;
};

// Validate product fields. For updates only the provided fields are checked.
const cleanProduct = (b, partial) => {
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  if (!partial || has('name')) out.name = str(b.name, 'Product name', { max: 160, required: true });
  if (!partial || has('sku')) out.sku = str(b.sku, 'SKU', { max: 100, required: true }).toUpperCase();
  if (!partial || has('barcode')) out.barcode = str(b.barcode, 'Barcode', { max: 100, required: true });
  if (!partial || has('category')) out.category = str(b.category, 'Category', { max: 100 }) || 'General';
  if (!partial || has('costPrice')) out.cost_price = num(b.costPrice, 'Cost price');
  if (!partial || has('sellingPrice')) out.selling_price = num(b.sellingPrice, 'Selling price');
  if (!partial && has('stockQuantity')) out.stock_quantity = num(b.stockQuantity, 'Stock quantity', { int: true });
  if (!partial || has('unit')) out.unit = str(b.unit, 'Unit', { max: 30 }) || 'pcs';
  if (!partial || has('lowStockThreshold')) out.low_stock_threshold = b.lowStockThreshold === undefined || b.lowStockThreshold === '' ? 10 : num(b.lowStockThreshold, 'Low stock threshold', { int: true });
  if (!partial || has('image')) {
    const img = b.image === undefined || b.image === null ? '' : String(b.image);
    if (img.length > 500000) throw bad('Image is too large.');
    if (img && !/^(data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+\/=]+|\/images\/[\w .()\-]+|https:\/\/[^\s"'<>]+)$/i.test(img)) throw bad('Invalid image.');
    out.image = img;
  }
  if (has('status')) {
    if (!['ACTIVE', 'ARCHIVED'].includes(b.status)) throw bad('Invalid status.');
    out.status = b.status;
  }
  return out;
};

const products = {
  async list({ search, category, status = 'ACTIVE', sort = '-createdAt' } = {}) {
    const where = [];
    const params = [];
    if (status !== 'ALL') { where.push('status = ?'); params.push(status); }
    if (category && category !== 'ALL') { where.push('category = ?'); params.push(category); }
    if (search && String(search).trim()) {
      const like = `%${likeEscape(String(search).trim().toLowerCase())}%`;
      where.push('(LOWER(name) LIKE ? OR LOWER(barcode) LIKE ? OR LOWER(sku) LIKE ?)');
      params.push(like, like, like);
    }
    const cols = { createdAt: 'created_at', name: 'name', sellingPrice: 'selling_price', costPrice: 'cost_price', stockQuantity: 'stock_quantity', category: 'category' };
    const desc = String(sort).startsWith('-');
    const col = cols[String(sort).replace(/^-/, '')] || 'created_at';
    const rows = await q(`SELECT * FROM products ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${col} ${desc ? 'DESC' : 'ASC'}`, params);
    return rows.map(mapProduct);
  },
  async byId(id) {
    const rows = await q('SELECT * FROM products WHERE id = ?', [id]);
    return mapProduct(rows[0]);
  },
  async byBarcode(barcode) {
    const rows = await q("SELECT * FROM products WHERE barcode = ? AND status = 'ACTIVE'", [barcode]);
    return mapProduct(rows[0]);
  },
  async create(body, userId) {
    const f = cleanProduct(body, false);
    const now = new Date();
    const id = uuid();
    const stock = f.stock_quantity || 0;
    const conn = await getPool().getConnection();
    try {
      await conn.beginTransaction();
      await conn.query(
        `INSERT INTO products (id, name, sku, barcode, category, cost_price, selling_price, stock_quantity, unit, low_stock_threshold, image, status, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, f.name, f.sku, f.barcode, f.category, f.cost_price, f.selling_price, stock, f.unit, f.low_stock_threshold, f.image, f.status || 'ACTIVE', now, now]
      );
      if (stock > 0) {
        await conn.query(
          `INSERT INTO stock_movements (id, product_id, type, previous_quantity, adjustment_quantity, new_quantity, reason, user_id, reference, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [uuid(), id, 'STOCK_IN', 0, stock, stock, 'Initial stock on product creation', userId, null, now, now]
        );
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    return products.byId(id);
  },
  async update(id, body) {
    // Stock is changed only through Inventory, never through a product edit.
    const { stockQuantity, ...rest } = body || {};
    const f = cleanProduct(rest, true);
    const keys = Object.keys(f);
    if (keys.length) {
      const sets = keys.map(k => `${k} = ?`).join(', ');
      const [res] = await getPool().query(`UPDATE products SET ${sets}, updated_at = ? WHERE id = ?`, [...keys.map(k => f[k]), new Date(), id]);
      if (!res.affectedRows) return null;
    }
    return products.byId(id);
  },
  // Permanently removes the product and its stock log. Past sales keep their own copy of the item.
  async remove(id) {
    const conn = await getPool().getConnection();
    try {
      await conn.beginTransaction();
      const [res] = await conn.query('DELETE FROM products WHERE id = ?', [id]);
      await conn.query('DELETE FROM stock_movements WHERE product_id = ?', [id]);
      await conn.commit();
      return res.affectedRows > 0;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }
};

/* ---------------- Users ---------------- */
const mapUser = (r) => r && ({
  _id: r.id,
  name: r.name,
  username: r.username,
  email: r.email || undefined,
  role: r.role,
  isActive: !!r.is_active,
  createdAt: r.created_at,
  updatedAt: r.updated_at
});

const users = {
  async count() {
    const rows = await q('SELECT COUNT(*) AS n FROM users');
    return Number(rows[0].n);
  },
  async list() {
    return (await q('SELECT * FROM users ORDER BY created_at DESC')).map(mapUser);
  },
  async byId(id) {
    const rows = await q('SELECT * FROM users WHERE id = ?', [id]);
    return mapUser(rows[0]);
  },
  async byUsernameWithPassword(username) {
    const rows = await q('SELECT * FROM users WHERE username = ?', [username]);
    if (!rows[0]) return null;
    return { ...mapUser(rows[0]), password: rows[0].password };
  },
  async create({ name, username, email, password, role }) {
    const n = str(name, 'Name', { max: 100, required: true });
    const u = str(username, 'Username', { max: 100, required: true }).toLowerCase();
    const e = str(email, 'Email', { max: 190 }).toLowerCase() || null;
    const pw = String(password || '');
    if (pw.length < 8) throw bad('Password must be at least 8 characters.');
    const r = role || 'CASHIER';
    if (!['ADMIN', 'CASHIER'].includes(r)) throw bad('Invalid role.');
    const hash = await bcrypt.hash(pw, 10);
    const now = new Date();
    const id = uuid();
    await getPool().query(
      'INSERT INTO users (id, name, username, email, password, role, is_active, created_at, updated_at) VALUES (?,?,?,?,?,?,1,?,?)',
      [id, n, u, e, hash, r, now, now]
    );
    return users.byId(id);
  },
  async update(id, { name, role, isActive, password }) {
    const existing = await users.byId(id);
    if (!existing) return null;
    const sets = [];
    const params = [];
    if (name !== undefined) { sets.push('name = ?'); params.push(str(name, 'Name', { max: 100, required: true })); }
    if (role !== undefined) {
      if (!['ADMIN', 'CASHIER'].includes(role)) throw bad('Invalid role.');
      sets.push('role = ?'); params.push(role);
    }
    if (isActive !== undefined) { sets.push('is_active = ?'); params.push(isActive ? 1 : 0); }
    if (password && String(password).length >= 8) { sets.push('password = ?'); params.push(await bcrypt.hash(String(password), 10)); }
    if (sets.length) await getPool().query(`UPDATE users SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, [...params, new Date(), id]);
    return users.byId(id);
  },
  checkPassword: (plain, hash) => bcrypt.compare(plain, hash)
};

/* ---------------- Settings ---------------- */
const SETTINGS_DEFAULTS = {
  storeName: 'FreshMart Supermarket',
  storeAddress: 'Phnom Penh, Cambodia',
  phone: '+855 12 345 678',
  defaultCurrency: 'USD',
  exchangeRate: Number(process.env.DEFAULT_EXCHANGE_RATE) || 4100,
  receiptFooter: 'Thank you for shopping with us! Please come again.',
  defaultLowStockThreshold: 10
};
const mapSettings = (r) => r && ({
  _id: r.id,
  storeName: r.store_name,
  storeAddress: r.store_address,
  phone: r.phone,
  defaultCurrency: r.default_currency,
  exchangeRate: r.exchange_rate,
  receiptFooter: r.receipt_footer,
  defaultLowStockThreshold: r.default_low_stock_threshold,
  createdAt: r.created_at,
  updatedAt: r.updated_at
});

const settings = {
  async get() {
    const rows = await q('SELECT * FROM settings ORDER BY created_at ASC LIMIT 1');
    if (rows[0]) return mapSettings(rows[0]);
    const d = SETTINGS_DEFAULTS;
    const now = new Date();
    const id = uuid();
    await getPool().query(
      'INSERT INTO settings (id, store_name, store_address, phone, default_currency, exchange_rate, receipt_footer, default_low_stock_threshold, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [id, d.storeName, d.storeAddress, d.phone, d.defaultCurrency, d.exchangeRate, d.receiptFooter, d.defaultLowStockThreshold, now, now]
    );
    return mapSettings((await q('SELECT * FROM settings WHERE id = ?', [id]))[0]);
  },
  async update(body) {
    const current = await settings.get();
    const next = {};
    const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
    if (has('storeName')) next.store_name = str(body.storeName, 'Store name', { max: 160, required: true });
    if (has('storeAddress')) next.store_address = str(body.storeAddress, 'Store address', { max: 255 });
    if (has('phone')) next.phone = str(body.phone, 'Phone', { max: 60 });
    if (has('defaultCurrency')) {
      if (!['USD', 'KHR'].includes(body.defaultCurrency)) throw bad('Default currency must be USD or KHR.');
      next.default_currency = body.defaultCurrency;
    }
    if (has('exchangeRate')) next.exchange_rate = num(body.exchangeRate, 'Exchange rate', { min: 1 });
    if (has('receiptFooter')) next.receipt_footer = str(body.receiptFooter, 'Receipt footer', { max: 255 });
    if (has('defaultLowStockThreshold')) next.default_low_stock_threshold = num(body.defaultLowStockThreshold, 'Low stock threshold', { int: true });
    const keys = Object.keys(next);
    if (keys.length) {
      await getPool().query(`UPDATE settings SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...keys.map(k => next[k]), new Date(), current._id]);
    }
    return settings.get();
  }
};

/* ---------------- Sales ---------------- */
const mapSale = (r, items = []) => ({
  _id: r.id,
  invoiceNumber: r.invoice_number,
  idempotencyKey: r.idempotency_key || undefined,
  cashier: r.cashier_name !== undefined && r.cashier_name !== null
    ? { _id: r.cashier_id, name: r.cashier_name, username: r.cashier_username }
    : { _id: r.cashier_id },
  items,
  subtotalUSD: r.subtotal_usd,
  discountUSD: r.discount_usd,
  totalUSD: r.total_usd,
  totalCostUSD: r.total_cost_usd,
  grossProfitUSD: r.gross_profit_usd,
  exchangeRate: r.exchange_rate,
  paymentCurrency: r.payment_currency,
  paymentMethod: r.payment_method,
  amountPaid: r.amount_paid,
  changeAmount: r.change_amount,
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at
});
const mapItem = (i) => ({
  product: i.product_id,
  name: i.name,
  barcode: i.barcode,
  quantity: i.quantity,
  costPrice: i.cost_price,
  unitPrice: i.unit_price,
  lineTotal: i.line_total
});

const SALE_SELECT = `SELECT s.*, u.name AS cashier_name, u.username AS cashier_username
  FROM sales s LEFT JOIN users u ON u.id = s.cashier_id`;

// Attach items to a list of sale rows with a single query.
const hydrateSales = async (rows) => {
  if (!rows.length) return [];
  const items = await q('SELECT * FROM sale_items WHERE sale_id IN (?) ORDER BY position ASC', [rows.map(r => r.id)]);
  const bySale = new Map();
  for (const i of items) {
    if (!bySale.has(i.sale_id)) bySale.set(i.sale_id, []);
    bySale.get(i.sale_id).push(mapItem(i));
  }
  return rows.map(r => mapSale(r, bySale.get(r.id) || []));
};

const sales = {
  async list({ cashierId, invoice, method, currency, startDate, endDate, limit = 300 } = {}) {
    const where = [];
    const params = [];
    if (cashierId) { where.push('s.cashier_id = ?'); params.push(cashierId); }
    if (invoice) { where.push('LOWER(s.invoice_number) LIKE ?'); params.push(`%${likeEscape(String(invoice).trim().toLowerCase())}%`); }
    if (method && method !== 'ALL') { where.push('s.payment_method = ?'); params.push(method); }
    if (currency && currency !== 'ALL') { where.push('s.payment_currency = ?'); params.push(currency); }
    if (startDate) { where.push('s.created_at >= ?'); params.push(new Date(startDate)); }
    if (endDate) { const e = new Date(endDate); e.setHours(23, 59, 59, 999); where.push('s.created_at <= ?'); params.push(e); }
    const rows = await q(`${SALE_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.created_at DESC LIMIT ${Number(limit) || 300}`, params);
    return hydrateSales(rows);
  },
  async between(start, end, status = 'COMPLETED') {
    const rows = await q(`${SALE_SELECT} WHERE s.created_at >= ? AND s.created_at <= ? AND s.status = ? ORDER BY s.created_at DESC`, [start, end, status]);
    return hydrateSales(rows);
  },
  async byId(id) {
    const rows = await q(`${SALE_SELECT} WHERE s.id = ?`, [id]);
    return (await hydrateSales(rows))[0] || null;
  },
  async byIdempotencyKey(key) {
    const rows = await q(`${SALE_SELECT} WHERE s.idempotency_key = ?`, [key]);
    return (await hydrateSales(rows))[0] || null;
  }
};

module.exports = { uuid, q, HttpError, bad, products, users, settings, sales, mapProduct };