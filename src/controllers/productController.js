const { products } = require('../store');

exports.getProducts = async (req, res, next) => {
  try {
    res.json({ success: true, data: await products.list(req.query) });
  } catch (err) {
    next(err);
  }
};

exports.getProductByBarcode = async (req, res, next) => {
  try {
    const product = await products.byBarcode(req.params.barcode.trim());
    if (!product) return res.status(404).json({ success: false, message: 'Product not found.' });
    res.json({ success: true, data: product });
  } catch (err) {
    next(err);
  }
};

exports.createProduct = async (req, res, next) => {
  try {
    const product = await products.create(req.body || {}, req.user._id);
    res.status(201).json({ success: true, data: product });
  } catch (err) {
    next(err);
  }
};

exports.updateProduct = async (req, res, next) => {
  try {
    const product = await products.update(req.params.id, req.body);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found.' });
    res.json({ success: true, data: product });
  } catch (err) {
    next(err);
  }
};

// Delete = remove from the database for good (past sales keep their own copy of the item).
exports.archiveProduct = async (req, res, next) => {
  try {
    const removed = await products.remove(req.params.id);
    if (!removed) return res.status(404).json({ success: false, message: 'Product not found.' });
    res.json({ success: true, data: { _id: req.params.id, deleted: true } });
  } catch (err) {
    next(err);
  }
};

exports.exportCSV = async (req, res, next) => {
  try {
    const list = await products.list({ status: 'ALL', sort: 'name' });
    const header = 'name,sku,barcode,category,costPrice,sellingPrice,stockQuantity,unit,lowStockThreshold,status\n';
    const rows = list.map(p =>
      [p.name, p.sku, p.barcode, p.category, p.costPrice, p.sellingPrice, p.stockQuantity, p.unit, p.lowStockThreshold, p.status]
        .map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')
    ).join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="products.csv"');
    res.send(header + rows);
  } catch (err) {
    next(err);
  }
};
