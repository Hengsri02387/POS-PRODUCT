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

    res.json({
      success: true,
      data: {
        totalTransactions: rangeSales.length,
        revenue: Math.round(revenue * 100) / 100,
        grossProfit: Math.round(grossProfit * 100) / 100,
        totalProducts: list.length,
        totalInventoryValue: Math.round(totalInventoryValue * 100) / 100,
        lowStockCount: lowStockProducts.length,
        lowStockProducts: lowStockProducts.slice(0, 10),
        recentTransactions: rangeSales.slice(0, 8),
        topSelling
      }
    });
  } catch (err) {
    next(err);
  }
};
