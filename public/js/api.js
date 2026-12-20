let dashRange = 'today';
let dashCustom = { start: '', end: '' };
const dashEsc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DASH_LABELS = { today: 'Today', yesterday: 'Yesterday', '7d': 'Last 7 days', '30d': 'Last 30 days', custom: 'Custom range' };

function dashChartSVG(series, kind) {
  const W = 900, H = 260, L = 46, R = 12, T = 14, B = 30;
  const max = Math.max(1, ...series.map((x) => x.revenue));
  const niceMax = Math.ceil(max / 5) * 5 || 5;
  const iw = W - L - R, ih = H - T - B;
  const bw = iw / series.length;
  const y = (v) => T + ih - (v / niceMax) * ih;
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const val = (niceMax / 4) * i, yy = y(val);
    g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="#e4e2d8" /><text x="${L - 6}" y="${yy + 4}" text-anchor="end" font-size="11" fill="#7a857e">$${val % 1 ? val.toFixed(1) : val}</text>`;
  }
  const every = Math.ceil(series.length / 12);
  series.forEach((x, i) => {
    const bx = L + i * bw + bw * 0.15, w = Math.max(2, bw * 0.7), yy = y(x.revenue);
    g += `<rect x="${bx}" y="${yy}" width="${w}" height="${T + ih - yy}" rx="3" fill="#138a55" opacity="${x.revenue ? 1 : 0.15}"><title>${x.label} — $${x.revenue.toFixed(2)} · ${x.count} sale(s) · profit $${x.profit.toFixed(2)}</title></rect>`;
    if (i % every === 0) g += `<text x="${bx + w / 2}" y="${H - 10}" text-anchor="middle" font-size="11" fill="#7a857e">${dashEsc(x.label)}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="Revenue by ${kind}">${g}</svg>`;
}

async function renderDashboard(container) {
  let qs = `range=${dashRange}`;
  if (dashRange === 'custom') {
    if (!dashCustom.start || !dashCustom.end) {
      const t = new Date().toISOString().slice(0, 10);
      dashCustom = { start: t, end: t };
    }
    qs += `&startDate=${dashCustom.start}&endDate=${dashCustom.end}`;
  }
  const res = await API.get('/dashboard/summary?' + qs);
  const d = res.data;
  const label = DASH_LABELS[dashRange];
  const rate = storeSettings.exchangeRate || 4100;
  const khr = (usd) => '៛' + Math.round(usd * rate).toLocaleString();
  const margin = d.revenue > 0 ? ((d.grossProfit / d.revenue) * 100).toFixed(1) : '0.0';
  const payTotal = (d.payment.CASH || 0) + (d.payment.QR || 0) || 1;
  const cashPct = Math.round(((d.payment.CASH || 0) / payTotal) * 100);
  const maxQty = Math.max(1, ...d.topSelling.map((t) => t.qty));

  container.innerHTML = `
    <div class="dash-toolbar">
      <div class="dash-chips">
        ${Object.keys(DASH_LABELS).map((k) => `<button type="button" class="dash-chip ${k === dashRange ? 'active' : ''}" data-range="${k}">${DASH_LABELS[k]}</button>`).join('')}
      </div>
      ${dashRange === 'custom' ? `<div class="dash-custom"><input type="date" id="dash-start" value="${dashCustom.start}" /><span>to</span><input type="date" id="dash-end" value="${dashCustom.end}" /><button type="button" class="btn btn-sm" id="dash-apply">Apply</button></div>` : ''}
      <button type="button" class="btn btn-secondary btn-sm" id="dash-refresh">↻ Refresh</button>
    </div>

    <div class="grid-4">
      <div class="card"><div class="stat-label">Revenue · ${label}</div><div class="stat-value">$${d.revenue.toFixed(2)}</div><div class="stat-sub">${khr(d.revenue)}</div></div>
      <div class="card"><div class="stat-label">Estimated Gross Profit</div><div class="stat-value" style="color:var(--green)">$${d.grossProfit.toFixed(2)}</div><div class="stat-sub">${margin}% margin</div></div>
      <div class="card"><div class="stat-label">Transactions</div><div class="stat-value">${d.totalTransactions}</div><div class="stat-sub">Avg sale $${d.averageSale.toFixed(2)}</div></div>
      <div class="card"><div class="stat-label">Inventory Value (at cost)</div><div class="stat-value">$${d.totalInventoryValue.toFixed(2)}</div><div class="stat-sub">${d.totalProducts} active products</div></div>
    </div>

    <div class="dash-row">
      <div class="card dash-wide">
        <h3>Sales ${d.granularity === 'hour' ? 'by hour' : 'by day'} <span class="dash-muted">· ${label}</span></h3>
        ${d.totalTransactions ? dashChartSVG(d.series, d.granularity) : '<p class="dash-empty">No sales in this period yet.</p>'}
      </div>
      <div class="card">
        <h3>Payment methods</h3>
        <div class="pay-bar"><div style="width:${cashPct}%"></div></div>
        <div class="pay-legend"><span><i class="dot cash"></i>Cash $${(d.payment.CASH || 0).toFixed(2)}</span><span><i class="dot qr"></i>QR $${(d.payment.QR || 0).toFixed(2)}</span></div>
        <h3 style="margin-top:18px">Stock status</h3>
        <div class="stock-pills">
          <span class="pill ${d.lowStockCount ? 'warn' : 'ok'}">${d.lowStockCount} low</span>
          <span class="pill ${d.outOfStockCount ? 'bad' : 'ok'}">${d.outOfStockCount} out of stock</span>
        </div>
      </div>
    </div>

    <div class="dash-row">
      <div class="card">
        <h3>Top selling <span class="dash-muted">· ${label}</span></h3>
        ${d.topSelling.length ? d.topSelling.map((t, i) => `
          <div class="top-item"><div class="top-head"><span>${i + 1}. ${dashEsc(t.name)}</span><b>${t.qty} sold · $${t.revenue.toFixed(2)}</b></div><div class="top-bar"><div style="width:${(t.qty / maxQty) * 100}%"></div></div></div>`).join('') : '<p class="dash-empty">No sales yet.</p>'}
      </div>
      <div class="card dash-wide">
        <h3>Recent transactions</h3>
        <div class="table-wrap"><table>
          <tr><th>Invoice</th><th>Time</th><th>Payment</th><th style="text-align:right">Total</th></tr>
          ${d.recentTransactions.map((s) => `<tr><td>${dashEsc(s.invoiceNumber)}</td><td>${new Date(s.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td><td>${dashEsc(s.paymentMethod)} · ${dashEsc(s.paymentCurrency)}</td><td style="text-align:right"><b>$${Number(s.totalUSD).toFixed(2)}</b></td></tr>`).join('') || '<tr><td colspan="4">No transactions in this period.</td></tr>'}
        </table></div>
      </div>
    </div>

    <div class="card">
      <h3>Low-Stock Alerts (${d.lowStockCount})</h3>
      <div class="table-wrap"><table>
        <tr><th>Product</th><th>SKU</th><th>Stock</th><th>Threshold</th></tr>
        ${d.lowStockProducts.map((p) => `<tr><td>${dashEsc(p.name)}</td><td>${dashEsc(p.sku)}</td><td style="color:var(--red);font-weight:700">${p.stockQuantity}</td><td>${p.lowStockThreshold}</td></tr>`).join('') || '<tr><td colspan="4">All stocked!</td></tr>'}
      </table></div>
    </div>
  `;

  container.querySelectorAll('.dash-chip').forEach((b) => b.addEventListener('click', () => { dashRange = b.dataset.range; renderDashboard(container); }));
  container.querySelector('#dash-refresh').addEventListener('click', () => renderDashboard(container));
  const apply = container.querySelector('#dash-apply');
  if (apply) apply.addEventListener('click', () => {
    const st = container.querySelector('#dash-start').value, en = container.querySelector('#dash-end').value;
    if (!st || !en || st > en) return alert('Please choose a valid date range.');
    dashCustom = { start: st, end: en };
    renderDashboard(container);
  });
}