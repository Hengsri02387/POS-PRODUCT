// TiDB / MySQL connection (mysql2). TiDB is MySQL-compatible, so the same driver works for both.
const fs = require('fs');
const mysql = require('mysql2/promise');

let pool = null;

// Read a setting from the environment. Tolerates small typing slips such as different
// capital letters, stray spaces in the name, or quote marks around the value.
const env = (name) => {
  const key = Object.keys(process.env).find(k => k.trim().toUpperCase() === name);
  const v = key === undefined ? undefined : process.env[key];
  return v === undefined ? undefined : String(v).trim().replace(/^["']|["']$/g, '');
};

const useSSL = () => String(env('TIDB_SSL') ?? 'true').toLowerCase() !== 'false';

const baseConfig = () => {
  const host = env('TIDB_HOST');
  const user = env('TIDB_USER');
  const missing = ['TIDB_HOST', 'TIDB_USER', 'TIDB_PASSWORD'].filter(n => !env(n));
  if (!host || !user) {
    const seen = Object.keys(process.env).filter(k => /tidb|db_|database/i.test(k));
    throw new Error(
      `Missing settings: ${missing.join(', ')}. Add them in Render -> Environment (or in .env on your computer). ` +
      `TiDB-related names the app can see: ${seen.length ? seen.join(', ') : 'none'}`
    );
  }
  return {
    host,
    port: Number(env('TIDB_PORT')) || 4000,
    user,
    password: env('TIDB_PASSWORD') || '',
    // TiDB Cloud requires a secure (TLS) connection. Node already trusts its certificate.
    ssl: useSSL()
      ? {
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
          // Optional: path to TiDB Cloud's CA file (only needed if the default certificates are rejected)
          ...(env('TIDB_CA_PATH') ? { ca: fs.readFileSync(env('TIDB_CA_PATH')) } : {})
        }
      : undefined,
    timezone: 'Z',
    charset: 'utf8mb4',
    dateStrings: false,
    supportBigNumbers: true
  };
};

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id CHAR(36) NOT NULL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    username VARCHAR(100) NOT NULL,
    email VARCHAR(190) NULL,
    password VARCHAR(100) NOT NULL,
    role VARCHAR(10) NOT NULL DEFAULT 'CASHIER',
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    UNIQUE KEY uq_users_username (username),
    UNIQUE KEY uq_users_email (email)
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id CHAR(36) NOT NULL PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    sku VARCHAR(100) NOT NULL,
    barcode VARCHAR(100) NOT NULL,
    category VARCHAR(100) NOT NULL DEFAULT 'General',
    cost_price DOUBLE NOT NULL DEFAULT 0,
    selling_price DOUBLE NOT NULL DEFAULT 0,
    stock_quantity INT NOT NULL DEFAULT 0,
    unit VARCHAR(30) NOT NULL DEFAULT 'pcs',
    low_stock_threshold INT NOT NULL DEFAULT 10,
    image MEDIUMTEXT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    UNIQUE KEY uq_products_sku (sku),
    UNIQUE KEY uq_products_barcode (barcode),
    KEY idx_products_category_status (category, status)
  )`,
  `CREATE TABLE IF NOT EXISTS stock_movements (
    id CHAR(36) NOT NULL PRIMARY KEY,
    product_id CHAR(36) NOT NULL,
    type VARCHAR(15) NOT NULL,
    previous_quantity INT NOT NULL,
    adjustment_quantity INT NOT NULL,
    new_quantity INT NOT NULL,
    reason VARCHAR(300) NOT NULL,
    user_id CHAR(36) NOT NULL,
    reference VARCHAR(100) NULL,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    KEY idx_sm_product (product_id, created_at),
    KEY idx_sm_created (created_at)
  )`,
  `CREATE TABLE IF NOT EXISTS sales (
    id CHAR(36) NOT NULL PRIMARY KEY,
    invoice_number VARCHAR(60) NOT NULL,
    idempotency_key VARCHAR(100) NULL,
    cashier_id CHAR(36) NOT NULL,
    subtotal_usd DOUBLE NOT NULL,
    discount_usd DOUBLE NOT NULL DEFAULT 0,
    total_usd DOUBLE NOT NULL,
    total_cost_usd DOUBLE NOT NULL,
    gross_profit_usd DOUBLE NOT NULL,
    exchange_rate DOUBLE NOT NULL,
    payment_currency VARCHAR(3) NOT NULL DEFAULT 'USD',
    payment_method VARCHAR(5) NOT NULL,
    amount_paid DOUBLE NOT NULL,
    change_amount DOUBLE NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'COMPLETED',
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    UNIQUE KEY uq_sales_invoice (invoice_number),
    UNIQUE KEY uq_sales_idem (idempotency_key),
    KEY idx_sales_created (created_at),
    KEY idx_sales_cashier (cashier_id, created_at)
  )`,
  `CREATE TABLE IF NOT EXISTS sale_items (
    id CHAR(36) NOT NULL PRIMARY KEY,
    sale_id CHAR(36) NOT NULL,
    product_id CHAR(36) NOT NULL,
    name VARCHAR(160) NOT NULL,
    barcode VARCHAR(100) NOT NULL,
    quantity INT NOT NULL,
    cost_price DOUBLE NOT NULL,
    unit_price DOUBLE NOT NULL,
    line_total DOUBLE NOT NULL,
    position INT NOT NULL DEFAULT 0,
    KEY idx_si_sale (sale_id)
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    id CHAR(36) NOT NULL PRIMARY KEY,
    store_name VARCHAR(160) NOT NULL,
    store_address VARCHAR(255) NOT NULL,
    phone VARCHAR(60) NOT NULL,
    default_currency VARCHAR(3) NOT NULL DEFAULT 'USD',
    exchange_rate DOUBLE NOT NULL DEFAULT 4100,
    receipt_footer VARCHAR(255) NOT NULL,
    default_low_stock_threshold INT NOT NULL DEFAULT 10,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL
  )`
];

const connectDB = async () => {
  const dbName = env('TIDB_DATABASE') || 'freshmart_pos';
  if (!/^[A-Za-z0-9_]+$/.test(dbName)) throw new Error('TIDB_DATABASE may only contain letters, numbers and _');
  const cfg = baseConfig();

  // Create the database if the account is allowed to (ignored otherwise).
  try {
    const admin = await mysql.createConnection(cfg);
    await admin.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4`);
    await admin.end();
  } catch (err) {
    console.warn('Could not auto-create the database (it may already exist):', err.message);
  }

  pool = mysql.createPool({
    ...cfg,
    database: dbName,
    waitForConnections: true,
    connectionLimit: 10,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000
  });

  await pool.query('SELECT 1');
  for (const sql of SCHEMA) await pool.query(`${sql} DEFAULT CHARSET=utf8mb4`);

  console.log('TiDB / MySQL connected successfully!');
  console.log('Database:', dbName, '| Host:', cfg.host);
};

const getPool = () => {
  if (!pool) throw new Error('Database is not connected yet.');
  return pool;
};

module.exports = connectDB;
module.exports.getPool = getPool;