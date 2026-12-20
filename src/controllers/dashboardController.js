const ExcelJS = require('exceljs');
const { products, sales, settings } = require('../store');

/* ------------------------------------------------------------------
   Store time zone. Cambodia is UTC+7 with no daylight saving.
   Render servers run on UTC, so "today", the hour chart and the Excel
   times are all calculated in store time, not server time.
   Override with the env var STORE_TZ_OFFSET_MIN if ever needed.
------------------------------------------------------------------- */
const OFFSET_MIN = Number.isFinite(Number(process.env.STORE_TZ_OFFSET_MIN)) && process.env.STORE_TZ_OFFSET_MIN !== undefined && process.env.STORE_TZ_OFFSET_MIN !== ''
  ? Number(process.env.STORE_TZ_OFFSET_MIN) : 420;
const OFFSET_MS = OFFSET_MIN * 60000;
const DAY_MS = 86400000;
const pad = (n) => String(n).padStart(2, '0');
const toLocal = (d) => new Date(new Date(d).getTime() + OFFSET_MS);          // read with getUTC*()
const startOfLocalDay = (d) => { const l = toLocal(d); l.setUTCHours(0, 0, 0, 0); return new Date(l.getTime() - OFFSET_MS); };
const endOfLocalDay = (d) => new Date(startOfLocalDay(d).getTime() + DAY_MS - 1);
const dayKey = (d) => { const l = toLocal(d); return `${l.getUTCFullYear()}-${pad(l.getUTCMonth() + 1)}-${pad(l.getUTCDate())}`; };
const timeKey = (d) => { const l = toLocal(d); return `${pad(l.getUTCHours())}:${pad(l.getUTCMinutes())}`; };
const parseLocalDate = (str) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(str || ''));
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) - OFFSET_MS) : null;
};
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function resolveRange(query = {}) {
  const { range = 'today', startDate, endDate } = query;
  const now = new Date();
  if (range === 'yesterday') {
    const y = new Date(now.getTime() - DAY_MS);
    return { range, start: startOfLocalDay(y), end: endOfLocalDay(y) };
  }
  if (range === '7d') return { range, start: startOfLocalDay(new Date(now.getTime() - 6 * DAY_MS)), end: endOfLocalDay(now) };
  if (range === '30d') return { range, start: startOfLocalDay(new Date(now.getTime() - 29 * DAY_MS)), end: endOfLocalDay(now) };
  if (range === 'custom') {
    const s = parseLocalDate(startDate), e = parseLocalDate(endDate);
    if (s && e) return { range, start: s, end: new Date(e.getTime() + DAY_MS - 1) };
  }
  return { range: 'today', start: startOfLocalDay(now), end: endOfLocalDay(now) };
}

// Revenue / profit per hour (single day) or per day (longer ranges) + payment split
function buildSeries(rangeSales, start, end) {
  const singleDay = dayKey(start) === dayKey(end);
  const series = [];
  const index = {};
  if (singleDay) {
    for (let h = 0; h < 24; h++) { index[h] = series.length; series.push({ label: `${pad(h)}:00`, revenue: 0, profit: 0, count: 0 }); }
  } else {
    let guard = 0;
    for (let t = startOfLocalDay(start).getTime(); t <= end.getTime() && guard++ < 400; t += DAY_MS) {
      const l = toLocal(new Date(t));
      index[dayKey(new Date(t))] = series.length;
      series.push({ label: `${pad(l.getUTCDate())}/${pad(l.getUTCMonth() + 1)}`, revenue: 0, profit: 0, count: 0 });
    }
  }
  const payment = { CASH: 0, QR: 0 };
  for (const sale of rangeSales) {
    const i = index[singleDay ? toLocal(sale.createdAt).getUTCHours() : dayKey(sale.createdAt)];
    if (i !== undefined) {
      series[i].revenue += sale.totalUSD;
      series[i].profit += sale.grossProfitUSD;
      series[i].count += 1;
    }
    const m = String(sale.paymentMethod || 'CASH').toUpperCase();
    payment[m] = (payment[m] || 0) + sale.totalUSD;
  }
  series.forEach((x) => { x.revenue = r2(x.revenue); x.profit = r2(x.profit); });
  Object.keys(payment).forEach((k) => { payment[k] = r2(payment[k]); });
  return { singleDay, series, payment };
}

function productTotals(rangeSales) {
  const map = {};
  for (const sale of rangeSales) {
    for (const item of sale.items) {
      if (!map[item.name]) map[item.name] = { name: item.name, qty: 0, revenue: 0 };
      map[item.name].qty += item.quantity;
      map[item.name].revenue += item.lineTotal;
    }
  }
  return Object.values(map).sort((a, b) => b.qty - a.qty);
}

exports.getSummary = async (req, res, next) => {
  try {
    const { range, start, end } = resolveRange(req.query);

    const rangeSales = await sales.between(start, end, 'COMPLETED');
    const list = await products.list({ status: 'ACTIVE' });

    const revenue = rangeSales.reduce((s, x) => s + x.totalUSD, 0);
    const grossProfit = rangeSales.reduce((s, x) => s + x.grossProfitUSD, 0);
    const totalInventoryValue = list.reduce((s, p) => s + p.stockQuantity * p.costPrice, 0);
    const lowStockProducts = list.filter(p => p.stockQuantity <= p.lowStockThreshold);
    const topSelling = productTotals(rangeSales).slice(0, 5);
    const { singleDay, series, payment } = buildSeries(rangeSales, start, end);

    res.json({
      success: true,
      data: {
        range,
        granularity: singleDay ? 'hour' : 'day',
        series,
        payment,
        averageSale: rangeSales.length ? r2(revenue / rangeSales.length) : 0,
        outOfStockCount: list.filter(p => p.stockQuantity <= 0).length,
        totalTransactions: rangeSales.length,
        revenue: r2(revenue),
        grossProfit: r2(grossProfit),
        totalProducts: list.length,
        totalInventoryValue: r2(totalInventoryValue),
        lowStockCount: lowStockProducts.length,
        lowStockProducts: lowStockProducts.sort((a, b) => a.stockQuantity - b.stockQuantity).slice(0, 10),
        recentTransactions: rangeSales.slice(0, 8),
        topSelling
      }
    });
  } catch (err) {
    next(err);
  }
};

/* ------------------------------ Excel export ------------------------------ */
const USD = '"$"#,##0.00';
const GREEN = 'FF138A55';

function styleHeader(row) {
  row.height = 22;
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
    c.alignment = { vertical: 'middle', horizontal: 'center' };
  });
}
function addTable(ws, columns, rows) {
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width, style: c.fmt ? { numFmt: c.fmt } : {} }));
  styleHeader(ws.getRow(1));
  rows.forEach((r) => ws.addRow(r));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
}

exports.exportExcel = async (req, res, next) => {
  try {
    const { range, start, end } = resolveRange(req.query);
    const cfg = await settings.get();
    const rate = cfg.exchangeRate || 4100;
    const rangeSales = await sales.between(start, end, 'COMPLETED');
    const list = await products.list({ status: 'ACTIVE' });

    const revenue = rangeSales.reduce((s, x) => s + x.totalUSD, 0);
    const profit = rangeSales.reduce((s, x) => s + x.grossProfitUSD, 0);
    const inventoryValue = list.reduce((s, p) => s + p.stockQuantity * p.costPrice, 0);
    const lowStock = list.filter((p) => p.stockQuantity <= p.lowStockThreshold).sort((a, b) => a.stockQuantity - b.stockQuantity);
    const { singleDay, series, payment } = buildSeries(rangeSales, start, end);
    const labels = { today: 'Today', yesterday: 'Yesterday', '7d': 'Last 7 days', '30d': 'Last 30 days', custom: 'Custom range' };
    const period = dayKey(start) === dayKey(end) ? dayKey(start) : `${dayKey(start)} to ${dayKey(end)}`;

    const wb = new ExcelJS.Workbook();
    wb.creator = cfg.storeName || 'FreshMart POS';
    wb.created = new Date();
    wb.calcProperties = { fullCalcOnLoad: true };

    // ---- Summary ----
    const ws = wb.addWorksheet('Summary');
    ws.columns = [{ width: 40 }, { width: 36 }];
    ws.mergeCells('A1:B1');
    ws.getCell('A1').value = `${cfg.storeName || 'FreshMart'} — Dashboard Report`;
    ws.getCell('A1').font = { bold: true, size: 16, color: { argb: GREEN } };
    ws.getRow(1).height = 26;
    const meta = [
      ['Period', `${labels[range] || range}  (${period})`],
      ['Generated', `${dayKey(new Date())} ${timeKey(new Date())}  (store time, UTC+${OFFSET_MIN / 60})`],
      ['Exchange rate', `1 USD = ${Number(rate).toLocaleString('en-US')} KHR`]
    ];
    meta.forEach((m, i) => { ws.getRow(3 + i).values = m; ws.getRow(3 + i).getCell(1).font = { bold: true }; });
    const head = ws.getRow(7); head.values = ['Metric', 'Value']; styleHeader(head);
    const metrics = [
      ['Revenue (USD)', r2(revenue), USD],
      ['Revenue (KHR)', Math.round(revenue * rate), '#,##0 "៛"'],
      ['Estimated gross profit (USD)', r2(profit), USD],
      ['Profit margin', revenue > 0 ? profit / revenue : 0, '0.0%'],
      ['Transactions', rangeSales.length, '0'],
      ['Average sale (USD)', rangeSales.length ? r2(revenue / rangeSales.length) : 0, USD],
      ['Cash payments (USD)', payment.CASH || 0, USD],
      ['QR payments (USD)', payment.QR || 0, USD],
      ['Card payments (USD)', payment.CARD || 0, USD],
      ['Inventory value at cost (USD)', r2(inventoryValue), USD],
      ['Active products', list.length, '0'],
      ['Low-stock products', lowStock.length, '0'],
      ['Out-of-stock products', list.filter((p) => p.stockQuantity <= 0).length, '0']
    ];
    metrics.forEach(([k, v, fmt], i) => {
      const row = ws.getRow(8 + i);
      row.values = [k, v];
      row.getCell(2).numFmt = fmt;
      row.getCell(2).alignment = { horizontal: 'right' };
      if (i % 2) row.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F8F5' } }; });
    });

    // ---- Sales trend ----
    addTable(wb.addWorksheet('Sales trend'), [
      { header: singleDay ? 'Hour' : 'Day', key: 'label', width: 14 },
      { header: 'Sales', key: 'count', width: 10, fmt: '0' },
      { header: 'Revenue (USD)', key: 'revenue', width: 16, fmt: USD },
      { header: 'Profit (USD)', key: 'profit', width: 16, fmt: USD }
    ], series);

    // ---- Top selling ----
    addTable(wb.addWorksheet('Top selling'), [
      { header: '#', key: 'rank', width: 6, fmt: '0' },
      { header: 'Product', key: 'name', width: 34 },
      { header: 'Qty sold', key: 'qty', width: 12, fmt: '0' },
      { header: 'Revenue (USD)', key: 'revenue', width: 16, fmt: USD }
    ], productTotals(rangeSales).map((p, i) => ({ rank: i + 1, name: p.name, qty: p.qty, revenue: r2(p.revenue) })));

    // ---- Transactions (with totals row) ----
    const tws = wb.addWorksheet('Transactions');
    const txRows = rangeSales.map((s) => ({
      invoice: s.invoiceNumber, date: dayKey(s.createdAt), time: timeKey(s.createdAt),
      cashier: (s.cashier && (s.cashier.name || s.cashier.username)) || '',
      method: s.paymentMethod, currency: s.paymentCurrency,
      subtotal: r2(s.subtotalUSD), discount: r2(s.discountUSD), total: r2(s.totalUSD), profit: r2(s.grossProfitUSD),
      paid: s.paymentCurrency === 'KHR' ? Math.round(s.amountPaid) : r2(s.amountPaid),
      change: s.paymentCurrency === 'KHR' ? Math.round(s.changeAmount) : r2(s.changeAmount),
      items: s.items.reduce((n, i) => n + i.quantity, 0)
    }));
    addTable(tws, [
      { header: 'Invoice', key: 'invoice', width: 26 },
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Time', key: 'time', width: 8 },
      { header: 'Cashier', key: 'cashier', width: 16 },
      { header: 'Method', key: 'method', width: 10 },
      { header: 'Currency', key: 'currency', width: 10 },
      { header: 'Subtotal (USD)', key: 'subtotal', width: 16, fmt: USD },
      { header: 'Discount (USD)', key: 'discount', width: 16, fmt: USD },
      { header: 'Total (USD)', key: 'total', width: 14, fmt: USD },
      { header: 'Profit (USD)', key: 'profit', width: 14, fmt: USD },
      { header: 'Amount paid (in currency)', key: 'paid', width: 22, fmt: '#,##0.00' },
      { header: 'Change (in currency)', key: 'change', width: 20, fmt: '#,##0.00' },
      { header: 'Items', key: 'items', width: 8, fmt: '0' }
    ], txRows);
    if (txRows.length) {
      const last = txRows.length + 1;
      const tot = tws.addRow({ invoice: 'TOTAL' });
      tot.getCell('subtotal').value = { formula: `SUM(G2:G${last})`, result: r2(txRows.reduce((s, r) => s + r.subtotal, 0)) };
      tot.getCell('discount').value = { formula: `SUM(H2:H${last})`, result: r2(txRows.reduce((s, r) => s + r.discount, 0)) };
      tot.getCell('total').value = { formula: `SUM(I2:I${last})`, result: r2(txRows.reduce((s, r) => s + r.total, 0)) };
      tot.getCell('profit').value = { formula: `SUM(J2:J${last})`, result: r2(txRows.reduce((s, r) => s + r.profit, 0)) };
      tot.getCell('items').value = { formula: `SUM(M2:M${last})`, result: txRows.reduce((s, r) => s + r.items, 0) };
      tot.eachCell({ includeEmpty: true }, (c) => { c.font = { bold: true }; c.border = { top: { style: 'thin' } }; });
    }

    // ---- Sale items ----
    const itemRows = [];
    rangeSales.forEach((s) => s.items.forEach((i) => itemRows.push({
      invoice: s.invoiceNumber, date: dayKey(s.createdAt), name: i.name, barcode: i.barcode || '',
      qty: i.quantity, price: r2(i.unitPrice), total: r2(i.lineTotal)
    })));
    addTable(wb.addWorksheet('Sale items'), [
      { header: 'Invoice', key: 'invoice', width: 26 },
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Product', key: 'name', width: 32 },
      { header: 'Barcode', key: 'barcode', width: 18 },
      { header: 'Qty', key: 'qty', width: 8, fmt: '0' },
      { header: 'Unit price (USD)', key: 'price', width: 16, fmt: USD },
      { header: 'Line total (USD)', key: 'total', width: 16, fmt: USD }
    ], itemRows);

    // ---- Low stock ----
    addTable(wb.addWorksheet('Low stock'), [
      { header: 'Product', key: 'name', width: 34 },
      { header: 'SKU', key: 'sku', width: 14 },
      { header: 'Barcode', key: 'barcode', width: 18 },
      { header: 'Stock', key: 'stock', width: 10, fmt: '0' },
      { header: 'Threshold', key: 'thr', width: 12, fmt: '0' }
    ], lowStock.map((p) => ({ name: p.name, sku: p.sku, barcode: p.barcode, stock: p.stockQuantity, thr: p.lowStockThreshold })));

    const fname = `FreshMart-Dashboard-${dayKey(start)}${dayKey(start) === dayKey(end) ? '' : '_to_' + dayKey(end)}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
};