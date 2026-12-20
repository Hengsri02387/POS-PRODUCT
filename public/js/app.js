// public/js/app.js
let storeSettings = { storeName: 'FreshMart POS', exchangeRate: 4100, receiptFooter: 'Thank you!' };
let productsCache = [];
let cart = [];

async function bootApp() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  document.getElementById('user-badge').textContent = `${currentUser.name} (${currentUser.role})`;

  document.querySelectorAll('.admin-only').forEach(el => {
    el.classList.toggle('hidden', currentUser.role !== 'ADMIN');
  });

  try {
    const s = await API.get('/settings');
    storeSettings = s.data;
    document.getElementById('rate-badge').textContent = `1 USD = ${storeSettings.exchangeRate.toLocaleString()} KHR`;
  } catch {}

  renderView('pos');
}

document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderView(btn.dataset.view);
  });
});

/* ---------- Mobile navigation drawer ---------- */
(function setupMobileNav() {
  const shell = document.getElementById('app-shell');
  const menuBtn = document.getElementById('menu-btn');
  const setOpen = (open) => {
    shell.classList.toggle('nav-open', open);
    document.body.classList.toggle('nav-lock', open);
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  menuBtn.addEventListener('click', () => setOpen(!shell.classList.contains('nav-open')));
  document.getElementById('nav-close').addEventListener('click', () => setOpen(false));
  document.getElementById('nav-backdrop').addEventListener('click', () => setOpen(false));
  document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => setOpen(false)));
  // Top-bar "Log out" button (mobile) does exactly what the sidebar button does
  document.getElementById('logout-top').addEventListener('click', () => { setOpen(false); document.getElementById('logout-btn').click(); });
  document.getElementById('logout-btn').addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  window.addEventListener('resize', () => { if (window.innerWidth > 900) setOpen(false); });
})();

async function renderView(view) {
  const titles = {
    pos: 'Point of Sale',
    dashboard: 'Dashboard',
    products: 'Product Management',
    inventory: 'Inventory Management',
    sales: 'Sales History',
    users: 'User Management',
    settings: 'Store Settings'
  };
  document.getElementById('view-title').textContent = titles[view] || view;
  const container = document.getElementById('view-container');
  container.innerHTML = '<p style="color:var(--muted)">Loading…</p>';

  try {
    if (view === 'pos') await renderPOS(container);
    else if (view === 'dashboard') await renderDashboard(container);
    else if (view === 'products') await renderProducts(container);
    else if (view === 'inventory') await renderInventory(container);
    else if (view === 'sales') await renderSales(container);
    else if (view === 'users') await renderUsers(container);
    else if (view === 'settings') await renderSettings(container);
  } catch (err) {
    container.innerHTML = `<div class="card" style="color:var(--red)">${err.message}</div>`;
  }
}

/* ---------- Image helper: resize + compress in the browser ---------- */
function resizeImage(file, max = 600, quality = 0.85) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) return reject(new Error('Please choose an image file.'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('This image cannot be opened.'));
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ---------- Scanner beep (like a real checkout) ---------- */
let _audioCtx;
function beep(ok = true) {
  try {
    _audioCtx = _audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = _audioCtx.createOscillator();
    const g = _audioCtx.createGain();
    o.type = ok ? 'square' : 'sawtooth';
    o.frequency.value = ok ? 1800 : 220;
    g.gain.value = 0.08;
    o.connect(g); g.connect(_audioCtx.destination);
    o.start();
    o.stop(_audioCtx.currentTime + (ok ? 0.09 : 0.35));
  } catch (_) { /* sound is optional */ }
}

/* ---------- Money helpers (prices are stored in USD; shown in Khmer Riel) ---------- */
const khrOf = (usd) => Math.round(Number(usd) * storeSettings.exchangeRate);
const fmtKHR = (usd) => `${khrOf(usd).toLocaleString()} ៛`;
const fmtUSD = (usd) => `$${Number(usd).toFixed(2)}`;

/* ---------- Edit product dialog (name + prices) ---------- */
function openEditProduct(p, onSaved) {
  const old = document.getElementById('edit-overlay');
  if (old) old.remove();
  const ov = document.createElement('div');
  ov.id = 'edit-overlay';
  ov.className = 'edit-overlay';
  ov.innerHTML = `
    <form class="edit-box">
      <h3>Edit product</h3>
      <label>Name<input name="name" value="${escapeHtml(p.name)}" required /></label>
      <label>Price currency
        <select name="cur"><option value="KHR" selected>KHR — Khmer Riel (៛)</option><option value="USD">USD — US Dollar ($)</option></select>
      </label>
      <label>Selling price <span class="cur-tag">(៛)</span><input name="sellingPrice" type="number" step="any" min="0" value="${khrOf(p.sellingPrice)}" required /></label>
      <label>Cost price <span class="cur-tag">(៛)</span><input name="costPrice" type="number" step="any" min="0" value="${khrOf(p.costPrice)}" required /></label>
      <small class="edit-hint" id="edit-hint"></small>
      <div class="edit-actions">
        <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="submit" class="btn">Save</button>
      </div>
    </form>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
  ov.querySelector('[data-cancel]').addEventListener('click', close);
  const form = ov.querySelector('form');
  const rate = storeSettings.exchangeRate;
  const hint = ov.querySelector('#edit-hint');
  const updateHint = () => {
    const cur = form.elements['cur'].value;
    const v = Number(form.elements['sellingPrice'].value) || 0;
    hint.textContent = cur === 'KHR' ? `≈ $${(v / rate).toFixed(2)} USD (1 USD = ${rate.toLocaleString()} ៛)` : `≈ ${Math.round(v * rate).toLocaleString()} ៛ (1 USD = ${rate.toLocaleString()} ៛)`;
  };
  form.elements['cur'].addEventListener('change', () => {
    const toKHR = form.elements['cur'].value === 'KHR';
    ov.querySelectorAll('.cur-tag').forEach(t => { t.textContent = toKHR ? '(៛)' : '($)'; });
    ['sellingPrice', 'costPrice'].forEach(n => {
      const v = Number(form.elements[n].value) || 0;
      form.elements[n].value = toKHR ? Math.round(v * rate) : Number((v / rate).toFixed(2));
    });
    updateHint();
  });
  form.elements['sellingPrice'].addEventListener('input', updateHint);
  updateHint();
  form.elements['sellingPrice'].focus();
  form.elements['sellingPrice'].select();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const toUSD = (v) => form.elements['cur'].value === 'KHR' ? Number(v) / rate : Number(v);
    const body = {
      name: form.elements['name'].value.trim(),
      sellingPrice: toUSD(form.elements['sellingPrice'].value),
      costPrice: toUSD(form.elements['costPrice'].value)
    };
    try {
      const res = await API.put(`/products/${p._id}`, body);
      close();
      showToast('Product updated');
      onSaved(res.data);
    } catch (err) {
      showToast(err.message, 'err');
    }
  });
}

async function renderPOS(container) {
  const res = await API.get('/products');
  productsCache = res.data;
  container.innerHTML = `
    <div class="pos-grid pos-grid-modern">
      <section class="pos-catalog">
        <div class="card catalog-card">
          <div class="scan-row">
            <div class="scan-input-wrap"><span class="scan-icon">⌕</span><input id="pos-search" type="text" autocomplete="off" placeholder="Scan barcode or search by product name / SKU..." autofocus /></div>
            <button id="camera-scan" class="btn btn-secondary camera-btn" type="button">▣ Scan with camera</button>
          </div>
          <small id="barcode-status" class="scan-hint">USB barcode scanner ready — scan the code and press Enter. Tip: type <b>5*</b>barcode to add 5 · <b>F2</b> scan · <b>F9</b> charge</small>
          <div id="cat-chips" class="chips"></div>
          <div class="catalog-toolbar"><strong>Products</strong><span id="product-count">${productsCache.length} items</span></div>
          <div id="pos-products" class="product-grid"></div>
        </div>
      </section>
      <aside class="pos-checkout">
        <div class="card cart-card">
          <div class="cart-title"><div><span class="eyebrow">CURRENT ORDER</span><h3>Shopping cart</h3></div><span id="cart-count" class="cart-count">0 items</span></div>
          <div id="big-total" class="big-total"></div>
          <div id="last-scan" class="last-scan idle"></div>
          <div id="cart-items" class="cart-items"></div>
          <div class="cart-controls">
            <div class="form-group"><label>Discount (USD)</label><input type="number" id="pos-discount" min="0" step="0.01" value="0" /></div>
            <div class="form-group"><label>Payment currency</label><select id="pos-currency"><option value="USD">USD — US Dollar ($)</option><option value="KHR">KHR — Khmer Riel (៛)</option></select></div>
            <div class="form-group"><label>Payment method</label><select id="pos-method"><option value="QR" selected>KHQR Payment</option><option value="CASH">Cash</option><option value="CARD">Card</option></select></div>
            <div class="form-group"><label>Amount paid <span id="paid-currency-label">(USD)</span></label><input type="number" id="pos-paid" min="0" step="0.01" value="0" placeholder="Enter amount received" /></div>
          </div>
          <div id="pos-totals" class="pos-total-box"></div>
          <div class="checkout-actions"><button id="pos-clear" class="btn btn-secondary">Clear cart</button><button id="pos-checkout" class="btn btn-success"><span>Charge</span><span id="charge-amt"></span></button></div>
          <p class="secure-note">🔒 Sale is recorded after payment confirmation.</p>
        </div>
      </aside>
    </div>
    <div id="khqr-modal" class="payment-overlay hidden">
      <div class="payment-dialog">
        <button id="khqr-close" class="modal-close" type="button" aria-label="Close">×</button>
        <span class="eyebrow">SECURE PAYMENT</span><h2>Scan to pay with KHQR</h2>
        <p class="payment-subtitle">Open your banking app and scan this merchant QR code.</p>
        <div class="khqr-card">
          <img src="/images/khqr.webp?v=2" alt="KHQR payment code" class="khqr-image" />
        </div>
        <div class="qr-amount"><span>Amount to pay</span><strong id="khqr-amount"></strong></div>
        <p class="qr-warning">Only confirm after your banking app shows the payment as successful.</p>
        <button id="khqr-confirm" class="btn btn-success confirm-payment">I've received the payment</button>
      </div>
    </div>
  `;

  const drawGrid = (list) => {
    document.getElementById('pos-products').innerHTML = list.map(p => {
      const visual = p.image
        ? `<img class="product-img" src="${escapeHtml(p.image)}" alt="" />`
        : `<span class="product-symbol">${escapeHtml((p.name || '?').trim().charAt(0).toUpperCase())}</span>`;
      return `
      <button type="button" class="product-tile${p.stockQuantity <= 0 ? ' out' : p.stockQuantity <= (p.lowStockThreshold ?? 5) ? ' low' : ''}" onclick="addToCart('${p._id}')">
        ${currentUser && currentUser.role === 'ADMIN' ? `<span class="tile-del" data-del-id="${p._id}" title="Delete product">🗑️</span>` : ''}
        ${currentUser && currentUser.role === 'ADMIN' ? `<span class="tile-edit" data-edit-id="${p._id}" title="Edit price">✏️</span>` : ''}
        ${currentUser && currentUser.role === 'ADMIN' ? `<span class="tile-cam" data-cam-id="${p._id}" title="${p.image ? 'Change photo' : 'Add photo'}">📷</span>` : ''}
        ${visual}<strong>${escapeHtml(p.name)}</strong>
        <span class="price">${fmtKHR(p.sellingPrice)}</span><span class="price-usd">${fmtUSD(p.sellingPrice)}</span>
        <span class="stock">${p.stockQuantity > 0 ? p.stockQuantity + ' ' + escapeHtml(p.unit || 'pcs') + ' left' : 'Out of stock'}</span>
        <span class="product-barcode">${escapeHtml(p.barcode || '')}</span>
      </button>`;
    }).join('') || '<p class="empty-products">No products found.</p>';
    document.getElementById('product-count').textContent = `${list.length} items`;
  };

  // Admin: click the camera badge on a product tile to take/choose a new photo
  const grid = document.getElementById('pos-products');
  grid.addEventListener('click', (e) => {
    const del = e.target.closest('.tile-del');
    if (del) {
      e.stopPropagation();
      e.preventDefault();
      const prod = productsCache.find(x => x._id === del.dataset.delId);
      if (!prod) return;
      if (!confirm(`Delete "${prod.name}" permanently?\n\nIt will be removed from the database and cannot be restored. Past sales keep their records.`)) return;
      API.del(`/products/${prod._id}`).then(() => {
        productsCache = productsCache.filter(x => x._id !== prod._id);
        cart = cart.filter(c => c.productId !== prod._id);
        updateCartUI();
        drawChips();
        applyFilter();
        showToast('Product deleted');
      }).catch(err => showToast(err.message, 'err'));
      return;
    }
    const ed = e.target.closest('.tile-edit');
    if (ed) {
      e.stopPropagation();
      e.preventDefault();
      const prod = productsCache.find(x => x._id === ed.dataset.editId);
      if (prod) openEditProduct(prod, (saved) => {
        const i = productsCache.findIndex(x => x._id === saved._id);
        if (i >= 0) productsCache[i] = { ...productsCache[i], ...saved };
        applyFilter();
      });
      return;
    }
    const cam = e.target.closest('.tile-cam');
    if (!cam) return;
    e.stopPropagation(); // don't add the product to the cart
    e.preventDefault();
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    document.body.appendChild(input); // keep it in the page so Chrome fires 'change'
    const id = cam.dataset.camId;
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.remove();
      if (!file) return;
      try {
        showToast('Uploading photo...');
        const image = await resizeImage(file);
        const res = await API.put(`/products/${id}`, { image });
        const saved = (res.data && res.data.image) || image;
        const i = productsCache.findIndex(x => x._id === id);
        if (i >= 0) productsCache[i] = { ...productsCache[i], image: saved };
        applyFilter();
        showToast('Photo updated');
      } catch (err) {
        console.error('Photo upload failed:', err);
        showToast('Photo upload failed: ' + err.message, 'err');
      }
    });
    input.click();
  }, true); // capture phase so it runs before the tile's onclick

  let activeCat = 'All';
  const applyFilter = () => {
    const q = (document.getElementById('pos-search')?.value || '').toLowerCase().trim();
    drawGrid(productsCache.filter(p => (activeCat === 'All' || (p.category || 'General') === activeCat) &&
      (!q || p.name.toLowerCase().includes(q) || String(p.barcode || '').toLowerCase().includes(q) || String(p.sku || '').toLowerCase().includes(q))));
  };
  const drawChips = () => {
    const cats = ['All', ...new Set(productsCache.map(p => p.category || 'General'))];
    const box = document.getElementById('cat-chips');
    box.innerHTML = cats.map(c => `<button type="button" class="chip${c === activeCat ? ' active' : ''}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('');
    box.querySelectorAll('.chip').forEach(b => b.addEventListener('click', () => { activeCat = b.dataset.cat; drawChips(); applyFilter(); }));
  };
  drawChips();
  drawGrid(productsCache);

  const searchInput = document.getElementById('pos-search');
  const barcodeStatus = document.getElementById('barcode-status');
  searchInput.focus();
  showLastScan(null, false);
  // Keyboard shortcuts: F2 = scan box, F9 = charge, Esc = clear scan box
  if (window._posKeys) document.removeEventListener('keydown', window._posKeys);
  window._posKeys = (e) => {
    if (!document.getElementById('pos-search')) return;
    if (e.key === 'F2') { e.preventDefault(); const i = document.getElementById('pos-search'); i.focus(); i.select(); }
    if (e.key === 'F9') { e.preventDefault(); beginCheckout(); }
    if (e.key === 'Escape') { const i = document.getElementById('pos-search'); if (i && document.activeElement === i) { i.value = ''; applyFilter(); } }
  };
  document.addEventListener('keydown', window._posKeys);
  searchInput.addEventListener('input', applyFilter);
  searchInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    processScan(searchInput.value.trim());
  });
  // Looks up a barcode and adds it to the cart. Returns true if added. Used by USB scanner AND camera.
  async function processScan(raw) {
    // Real-POS shortcut: type "5*" + barcode to add 5 at once
    const mult = raw.match(/^(\d{1,3})\s*[*xX]\s*(\S+)$/);
    const scanQty = mult ? Math.max(1, parseInt(mult[1], 10)) : 1;
    const code = mult ? mult[2] : raw;
    if (!code || searchInput.dataset.scanning === 'true') return false;
    searchInput.dataset.scanning = 'true';
    barcodeStatus.textContent = `Looking up barcode: ${code}`;
    try {
      let product = productsCache.find(p => String(p.barcode || '').trim() === code);
      if (!product) {
        const result = await API.get(`/products/barcode/${encodeURIComponent(code)}`);
        product = result.data;
        if (product && !productsCache.some(p => p._id === product._id)) productsCache.push(product);
      }
      if (!product) throw new Error('Product not found');
      if (!window.addToCart(product._id, scanQty)) { beep(false); searchInput.select(); return false; }
      beep(true);
      barcodeStatus.textContent = `✓ Added ${scanQty > 1 ? scanQty + ' × ' : ''}${product.name} — ${product.barcode}`;
      searchInput.value = '';
      applyFilter();
      return true;
    } catch (err) {
      beep(false);
      showLastScan(null, false, code);
      const wrap = document.querySelector('.scan-input-wrap');
      if (wrap) { wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake'); }
      const isAdmin = currentUser && currentUser.role === 'ADMIN';
      barcodeStatus.innerHTML = `Barcode not found: <strong>${escapeHtml(code)}</strong> — this product is not registered yet.${isAdmin ? ' <button type="button" class="link-btn" id="add-unknown">＋ Add this product</button>' : ''}`;
      const addBtn = document.getElementById('add-unknown');
      if (addBtn) addBtn.addEventListener('click', () => {
        window.pendingBarcode = code;
        document.querySelector('.nav-btn[data-view="products"]').click();
      });
      searchInput.select();
      return false;
    } finally {
      searchInput.dataset.scanning = 'false';
      if (!document.body.classList.contains('camera-open')) searchInput.focus();
    }
  }

  document.getElementById('pos-paid').addEventListener('input', (e) => { e.target.dataset.touched = '1'; });
  ['pos-discount', 'pos-paid'].forEach(id => document.getElementById(id).addEventListener('input', updateCartUI));
  ['pos-currency', 'pos-method'].forEach(id => document.getElementById(id).addEventListener('change', () => { document.getElementById('pos-paid').dataset.touched = ''; }));
  document.getElementById('pos-currency').addEventListener('change', updateCartUI);
  document.getElementById('pos-method').addEventListener('change', updateCartUI);
  document.getElementById('pos-clear').addEventListener('click', () => { cart = []; updateCartUI(); });
  document.getElementById('pos-checkout').addEventListener('click', beginCheckout);
  document.getElementById('khqr-close').addEventListener('click', () => document.getElementById('khqr-modal').classList.add('hidden'));
  document.getElementById('khqr-confirm').addEventListener('click', () => {
    document.getElementById('khqr-modal').classList.add('hidden');
    completeCheckout(true);
  });
  document.getElementById('camera-scan').addEventListener('click', () => {
    let count = 0;
    startCameraScanner(async (code) => {
      const ok = await processScan(code);
      if (ok) count++;
      return { ok, message: barcodeStatus.textContent, count };
    }, { continuous: true });
  });
  updateCartUI();
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}

let lastAddedId = null;
window.addToCart = (id, qty = 1) => {
  const p = productsCache.find(x => x._id === id);
  if (!p || p.stockQuantity <= 0) { showToast('Out of stock', 'err'); return false; }
  const existing = cart.find(c => c.productId === id);
  const have = existing ? existing.quantity : 0;
  if (have + qty > p.stockQuantity) {
    showToast(`Not enough stock — only ${p.stockQuantity} left`, 'err');
    return false;
  }
  if (existing) existing.quantity += qty;
  else cart.push({ productId: id, name: p.name, price: p.sellingPrice, image: p.image || '', quantity: qty, max: p.stockQuantity });
  lastAddedId = id;
  updateCartUI();
  showLastScan(p, true);
  return true;
};

// "Last scanned" display like a real POS terminal
function showLastScan(p, ok, code) {
  const box = document.getElementById('last-scan');
  if (!box) return;
  box.classList.remove('idle', 'ok', 'bad', 'pop');
  void box.offsetWidth;
  if (ok && p) {
    const line = cart.find(c => c.productId === p._id);
    box.classList.add('ok', 'pop');
    box.innerHTML = `
      ${p.image ? `<img class="ls-img" src="${escapeHtml(p.image)}" alt="" />` : `<span class="ls-img ls-letter">${escapeHtml((p.name || '?').charAt(0).toUpperCase())}</span>`}
      <div class="ls-info"><small>LAST SCANNED</small><strong>${escapeHtml(p.name)}</strong><span>${fmtKHR(p.sellingPrice)} · ${fmtUSD(p.sellingPrice)}</span></div>
      <div class="ls-qty">×${line ? line.quantity : 1}</div>`;
  } else if (code) {
    box.classList.add('bad', 'pop');
    box.innerHTML = `<span class="ls-x">✕</span><div class="ls-info"><small>BARCODE NOT FOUND</small><strong>${escapeHtml(code)}</strong></div>`;
  } else {
    box.classList.add('idle');
    box.innerHTML = '<span class="ls-wait">▮▯▮▮▯ Ready — scan an item</span>';
  }
}

function updateCartUI() {
  const box = document.getElementById('cart-items');
  if (!box) return;
  box.innerHTML = cart.map((c, i) => `
    <div class="cart-line${c.productId === lastAddedId ? ' flash' : ''}">
      <div class="cart-left">
        <span class="cart-no">${i + 1}</span>
        ${c.image ? `<img class="cart-thumb" src="${escapeHtml(c.image)}" alt="" />` : ''}
        <div class="cart-product"><strong>${escapeHtml(c.name)}</strong><small>${fmtKHR(c.price)} × ${c.quantity} = ${fmtKHR(c.price*c.quantity)}</small></div>
      </div>
      <div class="quantity-controls"><button class="btn btn-secondary btn-sm" onclick="cart[${i}].quantity=Math.max(1,cart[${i}].quantity-1);updateCartUI()">−</button><b>${c.quantity}</b><button class="btn btn-secondary btn-sm" onclick="cart[${i}].quantity=Math.min(cart[${i}].max,cart[${i}].quantity+1);updateCartUI()">+</button><button class="remove-item" onclick="cart.splice(${i},1);updateCartUI()">×</button></div>
    </div>
  `).join('') || '<div class="cart-empty"><span>🛒</span><strong>Your cart is empty</strong><small>Scan a barcode or select a product.</small></div>';

  if (lastAddedId) { const f = box.querySelector('.flash'); if (f) f.scrollIntoView({ block: 'nearest' }); lastAddedId = null; }
  if (!cart.length) showLastScan(null, false);
  const subtotal = cart.reduce((s, c) => s + c.price * c.quantity, 0);
  const discount = Number(document.getElementById('pos-discount').value) || 0;
  const totalUSD = Math.max(0, subtotal - discount);
  const totalKHR = Math.round(totalUSD * storeSettings.exchangeRate);
  const currency = document.getElementById('pos-currency').value;
  const expected = currency === 'KHR' ? totalKHR : Math.round(totalUSD*100)/100;
  // Only CASH is typed by the cashier. QR / Card are always the exact amount due.
  const payMethod = document.getElementById('pos-method').value;
  const paidEl = document.getElementById('pos-paid');
  paidEl.disabled = false;
  paidEl.placeholder = 'Enter amount received';
  // The cashier always types the amount received. Nothing is filled in automatically.
  if (paidEl.dataset.touched !== '1') paidEl.value = '';
  const paid = Number(paidEl.value) || 0;
  const change = Math.max(0, paid - expected);
  const bt = document.getElementById('big-total');
  if (bt) bt.innerHTML = `<small>TOTAL DUE</small><strong>${totalKHR.toLocaleString()} ៛</strong><span>$${totalUSD.toFixed(2)} USD · ${cart.reduce((n,c)=>n+c.quantity,0)} item(s)</span>`;
  document.getElementById('cart-count').textContent = `${cart.reduce((n,c)=>n+c.quantity,0)} items`;
  document.getElementById('paid-currency-label').textContent = `(${currency})`;
  const chargeBtn = document.getElementById('pos-checkout');
  const shortBy = cart.length ? Math.max(0, expected - paid) : 0;
  const notEnough = shortBy > 0.000001;
  if (chargeBtn && chargeBtn.dataset.busy !== '1') {
    chargeBtn.innerHTML = `<span>Charge</span><span>${currency === 'KHR' ? totalKHR.toLocaleString() + ' ៛' : '$' + totalUSD.toFixed(2)}</span>`;
    chargeBtn.disabled = notEnough;
    chargeBtn.title = notEnough ? 'Amount paid is not enough' : '';
  }
  document.getElementById('pos-totals').innerHTML = `
    <div class="total-row"><span>Subtotal</span><strong>$${subtotal.toFixed(2)}</strong></div>
    <div class="total-row"><span>Discount</span><strong>− $${discount.toFixed(2)}</strong></div>
    <div class="total-row grand-total"><span>Total</span><strong>${currency === 'KHR' ? `${totalKHR.toLocaleString()} ៛` : `$${totalUSD.toFixed(2)}`}</strong></div>
    <div class="total-convert">≈ $${totalUSD.toFixed(2)} USD · ${totalKHR.toLocaleString()} KHR</div>
    ${notEnough
      ? `<div class="total-row pay-short"><span>Not enough — need more</span><strong>${currency === 'KHR' ? `${Math.round(shortBy).toLocaleString()} ៛` : `$${shortBy.toFixed(2)}`}</strong></div>`
      : `<div class="total-row"><span>Change</span><strong>${currency === 'KHR' ? `${Math.round(change).toLocaleString()} ៛` : `$${change.toFixed(2)}`}</strong></div>`}
  `;
}

function beginCheckout() {
  if (!cart.length) return showToast('Cart is empty', 'err');
  const currency = document.getElementById('pos-currency').value;
  const method = document.getElementById('pos-method').value;
  const totalUSD = Math.max(0, cart.reduce((s,c)=>s+c.price*c.quantity,0) - (Number(document.getElementById('pos-discount').value)||0));
  const due = currency === 'KHR' ? Math.round(totalUSD * storeSettings.exchangeRate) : totalUSD;
  const paidNow = Number(document.getElementById('pos-paid').value) || 0;
  if (paidNow <= 0 || paidNow + 0.000001 < (currency === 'KHR' ? due : Math.round(due * 100) / 100)) {
    return showToast(`Insufficient payment. Required: ${currency === 'KHR' ? due.toLocaleString() + ' KHR' : '$' + due.toFixed(2)}`, 'err');
  }
  if (method === 'QR') {
    document.getElementById('khqr-amount').textContent = currency === 'KHR' ? `${due.toLocaleString()} ៛` : `$${due.toFixed(2)}`;
    document.getElementById('khqr-modal').classList.remove('hidden');
    return;
  }
  completeCheckout(false);
}

async function completeCheckout(qrConfirmed) {
  if (cart.length === 0) return showToast('Cart is empty', 'err');
  const currency = document.getElementById('pos-currency').value;
  const method = document.getElementById('pos-method').value;
  const subtotal = cart.reduce((s,c)=>s+c.price*c.quantity,0);
  const discount = Number(document.getElementById('pos-discount').value)||0;
  const due = Math.max(0, subtotal-discount);
  const amountDue = currency === 'KHR' ? Math.round(due*storeSettings.exchangeRate) : Math.round(due*100)/100;
  const paidInput = Number(document.getElementById('pos-paid').value)||0;
  // Every method: the amount entered must cover the total.
  const amountPaid = paidInput;
  if (amountPaid <= 0 || amountPaid + 0.000001 < amountDue) {
    return showToast(`Insufficient payment. Required: ${currency === 'KHR' ? amountDue.toLocaleString()+' KHR' : '$'+amountDue.toFixed(2)}`, 'err');
  }
  const button = document.getElementById('pos-checkout');
  if (button) { button.dataset.busy = '1'; button.disabled = true; button.textContent = 'Processing…'; }
  try {
    const res = await API.post('/sales/checkout', {
      items: cart.map(c => ({ productId: c.productId, quantity: c.quantity })),
      discountUSD: discount,
      paymentCurrency: currency,
      paymentMethod: method,
      amountPaid: amountPaid,
      idempotencyKey: `${Date.now()}-${Math.random().toString(36).slice(2)}`
    });
    printReceipt(res.data);
    cart = [];
    showToast(`Sale completed: ${res.data.invoiceNumber}`);
    renderView('pos');
  } catch (err) {
    showToast(err.message, 'err');
    if (button) { button.dataset.busy = ''; button.disabled = false; updateCartUI(); }
  }
}

/* ---------- Shared camera barcode scanner (ZXing, works in Chrome on Windows) ---------- */
let zxingReader = null;
let barcodeScanActive = false;

function loadZXing() {
  if (window.ZXing) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/@zxing/library@0.21.3'; // offline: download to /js/zxing.min.js and use '/js/zxing.min.js'
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load the scanner library. Check your internet connection.'));
    document.head.appendChild(s);
  });
}

function ensureCameraModal() {
  if (document.getElementById('camera-modal')) return;
  const div = document.createElement('div');
  div.id = 'camera-modal';
  div.className = 'payment-overlay hidden';
  div.innerHTML = `<div class="payment-dialog camera-dialog"><button id="camera-close" class="modal-close" type="button">×</button><h2>Scan product barcode</h2><p class="payment-subtitle">Allow camera access and point it at the product barcode.</p><video id="barcode-video" playsinline muted></video><p id="camera-status" class="scan-hint">Starting camera…</p></div>`;
  document.body.appendChild(div);
  document.getElementById('camera-close').addEventListener('click', stopCameraScanner);
  document.getElementById('camera-done').addEventListener('click', stopCameraScanner);
}

// onCode(code) is called with each scanned barcode.
// continuous:false (default) -> scan once, camera closes (used in Add Product form)
// continuous:true            -> camera stays open until the user presses Done / ×
async function startCameraScanner(onCode, opts = {}) {
  const continuous = !!opts.continuous;
  ensureCameraModal();
  const modal = document.getElementById('camera-modal');
  const status = document.getElementById('camera-status');
  modal.classList.remove('hidden');
  document.body.classList.add('camera-open');
  status.textContent = 'Starting camera…';
  let lastCode = '', lastTime = 0, busy = false;
  try {
    await loadZXing();
    zxingReader = new ZXing.BrowserMultiFormatReader();
    barcodeScanActive = true;
    await zxingReader.decodeFromVideoDevice(null, 'barcode-video', async (result) => {
      if (!result || !barcodeScanActive || busy) return;
      const code = result.getText();
      const now = Date.now();
      // ignore the same barcode seen again within 2.5s (camera sees it many times per second)
      if (continuous && code === lastCode && now - lastTime < 2500) return;
      lastCode = code; lastTime = now;
      if (!continuous) {
        barcodeScanActive = false;
        stopCameraScanner();
        if (typeof onCode === 'function') onCode(code);
        return;
      }
      busy = true;
      try {
        const r = typeof onCode === 'function' ? await onCode(code) : null;
        if (r) {
          status.textContent = (r.ok ? `✓ ${r.message}` : `✕ ${r.message}`) + (r.count ? `  ·  ${r.count} scanned` : '');
          status.style.color = r.ok ? '#1f8a55' : '#c0392b';
        }
      } finally {
        busy = false;
        lastTime = Date.now();
      }
    });
    status.style.color = '';
    status.textContent = continuous ? 'Ready — hold each barcode in front of the camera.' : 'Hold the barcode steady in front of the camera.';
  } catch (err) {
    const name = err && err.name;
    let msg;
    if (name === 'NotAllowedError' || /denied/i.test(err.message)) {
      msg = 'Camera is blocked. Click the icon left of the address bar → Site settings → Camera → Allow, then reload.';
    } else if (name === 'NotFoundError') {
      msg = 'No camera found on this PC. Use a USB barcode scanner or type the barcode.';
    } else if (name === 'NotReadableError') {
      msg = 'Camera is in use by another app or tab. Close it and try again.';
    } else {
      msg = `Cannot start camera: ${err.message}`;
    }
    status.textContent = msg;
  }
}

function stopCameraScanner() {
  barcodeScanActive = false;
  document.body.classList.remove('camera-open');
  const _s = document.getElementById('pos-search'); if (_s) _s.focus();
  if (zxingReader) { try { zxingReader.reset(); } catch {} zxingReader = null; }
  const video = document.getElementById('barcode-video');
  if (video) video.srcObject = null;
  const modal = document.getElementById('camera-modal');
  if (modal) modal.classList.add('hidden');
}

function printReceipt(sale) {
  const el = document.getElementById('receipt-print');
  const rate = sale.exchangeRate || storeSettings.exchangeRate;
  const khr = (usd) => `${Math.round(usd * rate).toLocaleString()} ៛`;
  const usd = (v) => `$${Number(v).toFixed(2)}`;
  const money = (v, cur) => cur === 'KHR' ? `${Math.round(v).toLocaleString()} ៛` : usd(v);
  const methodLabel = { QR: 'KHQR', CASH: 'Cash', CARD: 'Card' }[sale.paymentMethod] || sale.paymentMethod;
  const d = new Date(sale.createdAt);
  const pad = (n) => String(n).padStart(2, '0');
  const dateStr = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  const timeStr = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const qtyTotal = sale.items.reduce((n, i) => n + i.quantity, 0);
  const row = (l, r, cls = '') => `<div class="row ${cls}"><span>${l}</span><span>${r}</span></div>`;

  el.innerHTML = `<div class="rc">
    <div class="c">
      <div class="shop">${escapeHtml(storeSettings.storeName || 'FreshMart')}</div>
      ${storeSettings.storeAddress ? `<div class="sub">${escapeHtml(storeSettings.storeAddress)}</div>` : ''}
      ${storeSettings.phone ? `<div class="sub">Tel: ${escapeHtml(storeSettings.phone)}</div>` : ''}
      <div class="title">RECEIPT · វិក្កយបត្រ</div>
    </div>
    <div class="dash"></div>
    ${row('Invoice', escapeHtml(sale.invoiceNumber))}
    ${row('Date', `${dateStr} ${timeStr}`)}
    ${row('Cashier', escapeHtml(sale.cashier?.name || sale.cashier?.username || '-'))}
    <div class="solid"></div>
    ${row('ITEM', 'AMOUNT', 'head')}
    ${sale.items.map(i => `
      <div class="item-name">${escapeHtml(i.name)}</div>
      ${row(`${i.quantity} x ${khr(i.unitPrice)}`, khr(i.lineTotal), 'item-line')}
    `).join('')}
    <div class="dash"></div>
    ${row(`Subtotal (${qtyTotal} item${qtyTotal > 1 ? 's' : ''})`, khr(sale.subtotalUSD))}
    ${sale.discountUSD > 0 ? row('Discount', `- ${khr(sale.discountUSD)}`) : ''}
    <div class="solid"></div>
    ${row('TOTAL', khr(sale.totalUSD), 'grand')}
    ${row('Total (USD)', usd(sale.totalUSD), 'usd-total')}
    <div class="dash"></div>
    ${row('Payment', methodLabel)}
    ${row('Paid', money(sale.amountPaid, sale.paymentCurrency))}
    ${row('Change', money(sale.changeAmount, sale.paymentCurrency))}
    <div class="dash"></div>
    <div class="c small">Exchange rate: 1 USD = ${Number(rate).toLocaleString()} ៛</div>
    <div class="c"><span class="stamp">PAID</span></div>
    <div class="c thanks">${escapeHtml(storeSettings.receiptFooter || 'Thank you for shopping with us!')}</div>
    <div class="c small">សូមអរគុណ! សូមអញ្ជើញមកម្តងទៀត</div>
  </div>`;

  // Size the paper to the receipt so there is no long blank tail
  el.style.cssText = 'display:block;position:absolute;left:-9999px;top:0;width:80mm;padding:4mm 4mm 6mm;box-sizing:border-box;visibility:hidden;';
  const heightMm = Math.ceil(el.offsetHeight * 25.4 / 96) + 4;
  el.style.cssText = '';
  let pageStyle = document.getElementById('receipt-page-style');
  if (!pageStyle) {
    pageStyle = document.createElement('style');
    pageStyle.id = 'receipt-page-style';
    document.head.appendChild(pageStyle);
  }
  pageStyle.textContent = `@media print { @page { size: 80mm ${heightMm}mm; margin: 0; } }`;
  window.print();
}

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

// Downloads the dashboard (for the selected date range) as an .xlsx file
async function exportDashboardExcel(btn) {
  let qs = `range=${dashRange}`;
  if (dashRange === 'custom') qs += `&startDate=${dashCustom.start}&endDate=${dashCustom.end}`;
  const original = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = 'Preparing…';
  try {
    const res = await fetch('/api/dashboard/export?' + qs, { headers: { Authorization: `Bearer ${API.getToken()}` } });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `Export failed (${res.status})`);
    }
    const blob = await res.blob();
    const m = /filename="?([^";]+)"?/i.exec(res.headers.get('Content-Disposition') || '');
    const name = m ? m[1] : `FreshMart-Dashboard-${new Date().toISOString().slice(0, 10)}.xlsx`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    showToast(`Downloaded ${name}`);
  } catch (err) {
    showToast(err.message, 'err');
  } finally {
    btn.disabled = false;
    btn.innerHTML = original;
  }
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
      <button type="button" class="btn btn-sm dash-export" id="dash-export">⬇ Export Excel</button>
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
  container.querySelector('#dash-export').addEventListener('click', (e) => exportDashboardExcel(e.currentTarget));
  const apply = container.querySelector('#dash-apply');
  if (apply) apply.addEventListener('click', () => {
    const st = container.querySelector('#dash-start').value, en = container.querySelector('#dash-end').value;
    if (!st || !en || st > en) return alert('Please choose a valid date range.');
    dashCustom = { start: st, end: en };
    renderDashboard(container);
  });
}

let showDeletedProducts = false;
async function renderProducts(container) {
  const res = await API.get('/products');
  const isActive = (p) => String(p.status).toUpperCase() === 'ACTIVE';
  const deletedCount = res.data.filter(p => !isActive(p)).length;
  const rows = showDeletedProducts ? res.data : res.data.filter(isActive);
  container.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <h3>Add Product</h3>
      <form id="prod-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-top:10px">
        <div class="img-field">
          <div id="prod-img-preview" class="img-preview"><span>No image</span></div>
          <div class="img-actions">
            <label class="btn btn-secondary btn-sm img-pick">Choose image<input type="file" id="prod-img-input" accept="image/*" hidden /></label>
            <button type="button" id="prod-img-remove" class="btn btn-secondary btn-sm hidden">Remove</button>
          </div>
        </div>
        <input name="name" placeholder="Name" required />
        <input name="sku" placeholder="SKU" required />
        <div class="field-scan">
          <input name="barcode" id="prod-barcode" placeholder="Barcode (scan or type)" autocomplete="off" required />
          <button type="button" id="prod-scan-btn" class="scan-btn">▣ Scan</button>
        </div>
        <input name="category" placeholder="Category" value="General" required />
        <select name="priceCur" title="Price currency"><option value="KHR">Prices in ៛ (Riel)</option><option value="USD">Prices in $ (USD)</option></select>
        <input name="costPrice" type="number" step="any" min="0" placeholder="Cost Price" required />
        <input name="sellingPrice" type="number" step="any" min="0" placeholder="Selling Price" required />
        <input name="stockQuantity" type="number" placeholder="Initial Stock" value="0" required />
        <button class="btn" type="submit">Add Product</button>
      </form>
    </div>
    <div class="card table-wrap">
      ${deletedCount ? `<label class="show-deleted"><input type="checkbox" id="show-deleted" ${showDeletedProducts ? 'checked' : ''} /> Show deleted products (${deletedCount})</label>` : ''}
      <table>
        <tr><th>Image</th><th>Name</th><th>SKU</th><th>Barcode</th><th>Cost</th><th>Price</th><th>Stock</th><th>Status</th><th>Photo</th></tr>
        ${rows.map(p => `<tr${isActive(p) ? '' : ' class="row-deleted"'}>
          <td>${p.image ? `<img class="thumb" src="${escapeHtml(p.image)}" alt="" />` : `<span class="thumb thumb-empty">${escapeHtml((p.name || '?').trim().charAt(0).toUpperCase())}</span>`}</td>
          <td>${p.name}</td><td>${p.sku}</td><td>${p.barcode}</td><td>${fmtKHR(p.costPrice)}<br><small>${fmtUSD(p.costPrice)}</small></td><td>${fmtKHR(p.sellingPrice)}<br><small>${fmtUSD(p.sellingPrice)}</small></td><td>${p.stockQuantity}</td>
          <td><span class="pill ${String(p.status).toUpperCase() === 'ACTIVE' ? 'pill-ok' : 'pill-bad'}">${p.status}</span></td>
          <td>
            ${isActive(p) ? `            <label class="btn btn-secondary btn-sm img-pick">${p.image ? 'Change' : 'Add photo'}<input type="file" accept="image/*" hidden data-img-id="${p._id}" /></label>
            ${p.image ? `<button type="button" class="btn btn-secondary btn-sm" data-img-remove="${p._id}">Remove</button>` : ''}
            <button type="button" class="btn btn-secondary btn-sm" data-edit-prod="${p._id}">Edit price</button>
            <button type="button" class="btn btn-secondary btn-sm btn-danger-sm" data-del-prod="${p._id}">Delete</button>
` : `<button type="button" class="btn btn-secondary btn-sm" data-restore-prod="${p._id}">Restore</button> <button type="button" class="btn btn-secondary btn-sm btn-danger-sm" data-del-prod="${p._id}">Delete forever</button>`}
          </td>
        </tr>`).join('')}
      </table>
    </div>
  `;

  const form = document.getElementById('prod-form');
  const barcodeInput = document.getElementById('prod-barcode');
  const existingBarcodes = new Set(res.data.map(p => String(p.barcode || '').trim()));
  if (window.pendingBarcode) {
    barcodeInput.value = window.pendingBarcode;
    window.pendingBarcode = '';
    form.elements['name'].focus();
  }

  // --- Image picker for the new product ---
  let imageData = '';
  const imgInput = document.getElementById('prod-img-input');
  const imgPreview = document.getElementById('prod-img-preview');
  const imgRemove = document.getElementById('prod-img-remove');
  const setPreview = () => {
    imgPreview.innerHTML = imageData ? `<img src="${imageData}" alt="" />` : '<span>No image</span>';
    imgRemove.classList.toggle('hidden', !imageData);
  };
  imgInput.addEventListener('change', async () => {
    const file = imgInput.files[0];
    if (!file) return;
    try {
      imageData = await resizeImage(file);
      setPreview();
    } catch (err) {
      showToast(err.message, 'err');
    }
    imgInput.value = '';
  });
  imgRemove.addEventListener('click', () => { imageData = ''; setPreview(); });

  // --- Change / remove photo of existing products ---
  container.querySelectorAll('input[data-img-id]').forEach(inp => {
    inp.addEventListener('change', async () => {
      const file = inp.files[0];
      if (!file) return;
      try {
        const image = await resizeImage(file);
        await API.put(`/products/${inp.dataset.imgId}`, { image });
        showToast('Photo updated');
        renderView('products');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });
  container.querySelectorAll('button[data-img-remove]').forEach(btn => {
    btn.addEventListener('click', async () => {
      try {
        await API.put(`/products/${btn.dataset.imgRemove}`, { image: '' });
        showToast('Photo removed');
        renderView('products');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });

  container.querySelectorAll('button[data-edit-prod]').forEach(btn => {
    btn.addEventListener('click', () => {
      const prod = res.data.find(x => x._id === btn.dataset.editProd);
      if (prod) openEditProduct(prod, () => renderView('products'));
    });
  });

  const tgl = document.getElementById('show-deleted');
  if (tgl) tgl.addEventListener('change', () => { showDeletedProducts = tgl.checked; renderView('products'); });
  container.querySelectorAll('button[data-restore-prod]').forEach(btn => {
    btn.addEventListener('click', async () => {
      try {
        await API.put(`/products/${btn.dataset.restoreProd}`, { status: 'ACTIVE' });
        showToast('Product restored');
        renderView('products');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });
  container.querySelectorAll('button[data-del-prod]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const prod = res.data.find(x => x._id === btn.dataset.delProd);
      if (!prod || !confirm(`Delete "${prod.name}" permanently?\n\nIt will be removed from the database and cannot be restored. Past sales keep their records.`)) return;
      try {
        await API.del(`/products/${prod._id}`);
        showToast('Product deleted');
        renderView('products');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });

  // --- Barcode capture ---
  const fillBarcode = (code) => {
    barcodeInput.value = code;
    if (existingBarcodes.has(String(code).trim())) showToast('This barcode already exists in your products', 'err');
    else showToast(`Barcode captured: ${code}`);
    form.elements['costPrice'].focus();
  };
  document.getElementById('prod-scan-btn').addEventListener('click', () => startCameraScanner(fillBarcode));
  barcodeInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (barcodeInput.value.trim()) fillBarcode(barcodeInput.value.trim());
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    const div = body.priceCur === 'KHR' ? storeSettings.exchangeRate : 1;
    delete body.priceCur;
    body.costPrice = Number(body.costPrice) / div;
    body.sellingPrice = Number(body.sellingPrice) / div;
    body.stockQuantity = Number(body.stockQuantity);
    body.image = imageData;
    try {
      await API.post('/products', body);
      showToast('Product added');
      renderView('products');
    } catch (err) {
      showToast(err.message, 'err');
    }
  });
}

async function renderInventory(container) {
  const [pRes, mRes] = await Promise.all([API.get('/products'), API.get('/inventory/movements')]);
  container.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <h3>Adjust Stock</h3>
      <form id="inv-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-top:10px">
        <select name="productId" required>${pRes.data.map(p => `<option value="${p._id}">${p.name} (${p.stockQuantity})</option>`).join('')}</select>
        <select name="type"><option value="STOCK_IN">Stock In</option><option value="STOCK_OUT">Stock Out</option><option value="DAMAGED">Damaged</option><option value="ADJUSTMENT">Set Exact Qty</option></select>
        <input name="quantity" type="number" min="0" placeholder="Qty (0 allowed for exact adjustment)" required />
        <input name="reason" placeholder="Reason" required />
        <button class="btn" type="submit">Record</button>
      </form>
    </div>
    <div class="card table-wrap">
      <h3>Movement History</h3>
      <table>
        <tr><th>Date</th><th>Product</th><th>Type</th><th>Prev</th><th>Delta</th><th>New</th><th>Reason</th><th>User</th></tr>
        ${mRes.data.map(m => `<tr><td>${new Date(m.createdAt).toLocaleString()}</td><td>${m.product?.name || ''}</td><td><span class="pill pill-info">${m.type}</span></td><td>${m.previousQuantity}</td><td>${m.adjustmentQuantity}</td><td>${m.newQuantity}</td><td>${m.reason}</td><td>${m.user?.name || ''}</td></tr>`).join('')}
      </table>
    </div>
  `;
  document.getElementById('inv-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    body.quantity = Number(body.quantity);
    await API.post('/inventory/adjust', body);
    showToast('Stock adjusted');
    renderView('inventory');
  });
}

async function renderSales(container) {
  const res = await API.get('/sales');
  container.innerHTML = `
    <div class="card table-wrap">
      <table>
        <tr><th>Invoice</th><th>Date</th><th>Cashier</th><th>Items</th><th>Total</th><th>Method</th><th>Currency</th></tr>
        ${res.data.map(s => `<tr><td>${s.invoiceNumber}</td><td>${new Date(s.createdAt).toLocaleString()}</td><td>${s.cashier?.name || ''}</td><td>${s.items.length}</td><td>$${s.totalUSD.toFixed(2)}</td><td><span class="pill pill-info">${s.paymentMethod}</span></td><td>${s.paymentCurrency}</td></tr>`).join('')}
      </table>
    </div>
  `;
}

async function renderUsers(container) {
  const res = await API.get('/auth/users');
  container.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <h3>Create User</h3>
      <form id="user-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-top:10px">
        <input name="name" placeholder="Full Name" required />
        <input name="username" placeholder="Username" required />
        <input name="password" type="password" placeholder="Password (min 6)" required />
        <select name="role"><option value="CASHIER">CASHIER</option><option value="ADMIN">ADMIN</option></select>
        <button class="btn" type="submit">Create</button>
      </form>
    </div>
    <div class="card table-wrap">
      <table>
        <tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th></tr>
        ${res.data.map(u => `<tr><td>${u.name}</td><td>${u.username}</td><td><span class="pill pill-info">${u.role}</span></td><td><span class="pill ${u.isActive ? 'pill-ok' : 'pill-bad'}">${u.isActive ? 'Active' : 'Inactive'}</span></td></tr>`).join('')}
      </table>
    </div>
  `;
  document.getElementById('user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await API.post('/auth/users', Object.fromEntries(new FormData(e.target)));
    showToast('User created');
    renderView('users');
  });
}

async function renderSettings(container) {
  const res = await API.get('/settings');
  const s = res.data;
  container.innerHTML = `
    <div class="card" style="max-width:520px">
      <form id="settings-form">
        <div class="form-group"><label>Store Name</label><input name="storeName" value="${s.storeName}" /></div>
        <div class="form-group"><label>Address</label><input name="storeAddress" value="${s.storeAddress}" /></div>
        <div class="form-group"><label>Phone</label><input name="phone" value="${s.phone}" /></div>
        <div class="form-group"><label>USD/KHR Exchange Rate</label><input name="exchangeRate" type="number" value="${s.exchangeRate}" /></div>
        <div class="form-group"><label>Default Low-Stock Threshold</label><input name="defaultLowStockThreshold" type="number" value="${s.defaultLowStockThreshold}" /></div>
        <div class="form-group"><label>Receipt Footer</label><textarea name="receiptFooter">${s.receiptFooter}</textarea></div>
        <button class="btn" type="submit">Save Settings</button>
      </form>
    </div>
  `;
  document.getElementById('settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    body.exchangeRate = Number(body.exchangeRate);
    body.defaultLowStockThreshold = Number(body.defaultLowStockThreshold);
    const updated = await API.put('/settings', body);
    storeSettings = updated.data;
    document.getElementById('rate-badge').textContent = `1 USD = ${storeSettings.exchangeRate.toLocaleString()} KHR`;
    showToast('Settings saved');
  });
}

tryAutoLogin();