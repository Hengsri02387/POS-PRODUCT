const { products, sales } = require('../store');

exports.getSummary = async (req, res, next) => {
  try {
    const { range = 'today', startDate, endDate } = req.query;
    let start = new Date();
    let end = new Date();

    if (range === 'today') {
      start.setHours(0, 0, 0, 0);
    } else if (range === 'yesterday') {
      start.setDate(start.getDate() - 1);
      start.setHours(0, 0, 0, 0);
      end.setDate(end.getDate() - 1);
      end.setHours(23, 59, 59, 999);
    } else if (range === '7d') {
      start.setDate(start.getDate() - 6);
      start.setHours(0, 0, 0, 0);
    } else if (range === '30d') {
      start.setDate(start.getDate() - 29);
      start.setHours(0, 0, 0, 0);
    } else if (range === 'custom' && startDate && endDate) {
      start = new Date(startDate);
      end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
    }

    const rangeSales = await sales.between(start, end, 'COMPLETED');
    const list = await products.list({ status: 'ACTIVE' });

    const revenue = rangeSales.reduce((s, x) => s + x.totalUSD, 0);
    const grossProfit = rangeSales.reduce((s, x) => s + x.grossProfitUSD, 0);
    const totalInventoryValue = list.reduce((s, p) => s + p.stockQuantity * p.costPrice, 0);
    const lowStockProducts = list.filter(p => p.stockQuantity <= p.lowStockThreshold);

    const productMap = {};
    for (const sale of rangeSales) {
      for (const item of sale.items) {
        if (!productMap[item.name]) productMap[item.name] = { name: item.name, qty: 0, revenue: 0 };
        productMap[item.name].qty += item.quantity;
        productMap[item.name].revenue += item.lineTotal;
      }
    }
    const topSelling = Object.values(productMap).sort((a, b) => b.qty - a.qty).slice(0, 5);

    // ---- chart series: hourly for a single day, daily otherwise ----
    const pad = (n) => String(n).padStart(2, '0');
    const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const singleDay = dayKey(start) === dayKey(end);
    const series = [];
    const index = {};
    if (singleDay) {
      for (let h = 0; h < 24; h++) { index[h] = series.length; series.push({ label: `${pad(h)}:00`, revenue: 0, profit: 0, count: 0 }); }
    } else {
      const cur = new Date(start); cur.setHours(0, 0, 0, 0);
      const last = new Date(end); last.setHours(0, 0, 0, 0);
      let guard = 0;
      while (cur <= last && guard++ < 400) {
        index[dayKey(cur)] = series.length;
        series.push({ label: `${pad(cur.getDate())}/${pad(cur.getMonth() + 1)}`, revenue: 0, profit: 0, count: 0 });
        cur.setDate(cur.getDate() + 1);
      }
    }
    const payment = { CASH: 0, QR: 0 };
    for (const sale of rangeSales) {
      const d = new Date(sale.createdAt);
      const i = index[singleDay ? d.getHours() : dayKey(d)];
      if (i !== undefined) {
        series[i].revenue += sale.totalUSD;
        series[i].profit += sale.grossProfitUSD;
        series[i].count += 1;
      }
      const m = String(sale.paymentMethod || 'CASH').toUpperCase();
      payment[m] = (payment[m] || 0) + sale.totalUSD;
    }
    series.forEach((x) => { x.revenue = Math.round(x.revenue * 100) / 100; x.profit = Math.round(x.profit * 100) / 100; });
    Object.keys(payment).forEach((k) => { payment[k] = Math.round(payment[k] * 100) / 100; });

    res.json({
      success: true,
      data: {
        range,
        granularity: singleDay ? 'hour' : 'day',
        series,
        payment,
        averageSale: rangeSales.length ? Math.round((revenue / rangeSales.length) * 100) / 100 : 0,
        outOfStockCount: list.filter(p => p.stockQuantity <= 0).length,
        totalTransactions: rangeSales.length,
        revenue: Math.round(revenue * 100) / 100,
        grossProfit: Math.round(grossProfit * 100) / 100,
        totalProducts: list.length,
        totalInventoryValue: Math.round(totalInventoryValue * 100) / 100,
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