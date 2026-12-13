import {
  apiRequest,
  enableDialogLightDismiss,
  escapeHtml,
  formatDate,
  formatMoney,
  initPasswordToggles,
  initThemeToggle,
  renderStars,
  showToast,
  whatsappLink
} from './api.js';

const TOKEN_KEY = 'eliu_admin_token_v1';

const state = {
  token: sessionStorage.getItem(TOKEN_KEY) || '',
  products: [],
  orders: [],
  customers: [],
  expenses: [],
  uploadedMedia: null
};

// DOM refs
const loginScreen = document.getElementById('loginScreen');
const loginForm = document.getElementById('loginForm');
const adminUsername = document.getElementById('adminUsername');
const adminPassword = document.getElementById('adminPassword');
const adminApp = document.getElementById('adminApp');
const adminLogoutBtn = document.getElementById('adminLogoutBtn');
const exportExcelBtn = document.getElementById('exportExcelBtn');

const kpiGrid = document.getElementById('kpiGrid');
const daysRangeSelect = document.getElementById('daysRangeSelect');
const dailyChart = document.getElementById('dailyChart');
const dailyTableBody = document.getElementById('dailyTableBody');

const expenseForm = document.getElementById('expenseForm');
const expDate = document.getElementById('expDate');
const expType = document.getElementById('expType');
const expCategory = document.getElementById('expCategory');
const expAmount = document.getElementById('expAmount');
const expDescription = document.getElementById('expDescription');
const expensesTableBody = document.getElementById('expensesTableBody');

const productForm = document.getElementById('productForm');
const productFormTitle = document.getElementById('productFormTitle');
const saveProductBtn = document.getElementById('saveProductBtn');
const cancelEditBtn = document.getElementById('cancelEditBtn');
const prodId = document.getElementById('prodId');
const prodName = document.getElementById('prodName');
const prodCategory = document.getElementById('prodCategory');
const prodPrice = document.getElementById('prodPrice');
const prodCost = document.getElementById('prodCost');
const prodStock = document.getElementById('prodStock');
const prodRefCode = document.getElementById('prodRefCode');
const prodMediaUrl = document.getElementById('prodMediaUrl');
const prodDescription = document.getElementById('prodDescription');
const uploadDropzone = document.getElementById('uploadDropzone');
const prodFileInput = document.getElementById('prodFileInput');
const uploadPreview = document.getElementById('uploadPreview');
const referencesList = document.getElementById('referencesList');
const detailsList = document.getElementById('detailsList');
const addRefBtn = document.getElementById('addRefBtn');
const addDetailBtn = document.getElementById('addDetailBtn');
const adminProductsBody = document.getElementById('adminProductsBody');

const adminOrdersBody = document.getElementById('adminOrdersBody');
const adminCustomersBody = document.getElementById('adminCustomersBody');

const paymentConfigForm = document.getElementById('paymentConfigForm');
const cfgHolderName = document.getElementById('cfgHolderName');
const cfgStoreWhatsapp = document.getElementById('cfgStoreWhatsapp');
const cfgYapeNumber = document.getElementById('cfgYapeNumber');
const cfgPlinNumber = document.getElementById('cfgPlinNumber');
const cfgBankNumber = document.getElementById('cfgBankNumber');
const cfgOtherNumber = document.getElementById('cfgOtherNumber');

const adminReceiptDialog = document.getElementById('adminReceiptDialog');
const adminReceiptTitle = document.getElementById('adminReceiptTitle');
const adminReceiptBody = document.getElementById('adminReceiptBody');
const closeAdminReceiptBtn = document.getElementById('closeAdminReceiptBtn');
enableDialogLightDismiss(adminReceiptDialog);
closeAdminReceiptBtn?.addEventListener('click', () => adminReceiptDialog.close());

function adminHeaders() {
  return { 'X-Admin-Token': state.token };
}

function adminApi(url, options = {}) {
  return apiRequest(url, {
    ...options,
    headers: { ...adminHeaders(), ...(options.headers || {}) }
  });
}

function todayDateInput() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

expDate.value = todayDateInput();

// Tabs
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-tab');
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `tab-${target}`);
    });
  });
});

// Auth
async function checkSession() {
  if (!state.token) {
    showLogin();
    return;
  }
  try {
    const res = await adminApi('/api/admin/session');
    if (res.authenticated) {
      showApp();
      await loadAllAdminData();
    } else {
      showLogin();
    }
  } catch {
    showLogin();
  }
}

function showLogin() {
  loginScreen.classList.remove('hidden');
  adminApp.classList.add('hidden');
  adminLogoutBtn.classList.add('hidden');
  exportExcelBtn?.classList.add('hidden');
}

function showApp() {
  loginScreen.classList.add('hidden');
  adminApp.classList.remove('hidden');
  adminLogoutBtn.classList.remove('hidden');
  exportExcelBtn?.classList.remove('hidden');
}

async function downloadSalesExcel(triggerBtn) {
  const originalText = triggerBtn ? triggerBtn.textContent : '';
  try {
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = '⏳ Generando Excel...';
    }
    const res = await fetch('/api/export/excel?days=0', {
      headers: adminHeaders()
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'No se pudo generar el archivo Excel.');
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const fileName = match ? match[1] : `reporte-ventas-${todayDateInput()}.xlsx`;

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Excel descargado: ${fileName}`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = originalText;
    }
  }
}

exportExcelBtn?.addEventListener('click', () => downloadSalesExcel(exportExcelBtn));
document.querySelectorAll('[data-export-excel]').forEach((btn) => {
  btn.addEventListener('click', () => downloadSalesExcel(btn));
});

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const data = await apiRequest('/api/admin/login', {
      method: 'POST',
      body: {
        username: adminUsername.value.trim(),
        password: adminPassword.value
      }
    });
    state.token = data.token;
    sessionStorage.setItem(TOKEN_KEY, data.token);
    adminUsername.value = '';
    adminPassword.value = '';
    showApp();
    showToast('Sesión iniciada correctamente.', 'success');
    await loadAllAdminData();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

adminLogoutBtn.addEventListener('click', async () => {
  try {
    await adminApi('/api/admin/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  state.token = '';
  sessionStorage.removeItem(TOKEN_KEY);
  showLogin();
  showToast('Sesión cerrada.');
});

async function loadAllAdminData() {
  await Promise.all([loadFinance(), loadProducts(), loadOrders(), loadCustomers(), loadPaymentConfig()]);
}

async function loadPaymentConfig() {
  try {
    const data = await adminApi('/api/payment-config');
    const cfg = data.paymentConfig;
    if (!cfg) return;
    cfgHolderName.value = cfg.holderName || '';
    cfgStoreWhatsapp.value = cfg.storeWhatsapp || '';
    const byId = Object.fromEntries((cfg.methods || []).map((m) => [m.id, m]));
    cfgYapeNumber.value = byId.yape?.number || '';
    cfgPlinNumber.value = byId.plin?.number || '';
    cfgBankNumber.value = byId.transferencia?.number || '';
    cfgOtherNumber.value = byId.otro?.number || '';
  } catch {
    // ignore
  }
}

paymentConfigForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await adminApi('/api/payment-config', {
      method: 'PUT',
      body: {
        holderName: cfgHolderName.value.trim(),
        storeWhatsapp: cfgStoreWhatsapp.value.trim(),
        methods: [
          { id: 'yape', number: cfgYapeNumber.value.trim() },
          { id: 'plin', number: cfgPlinNumber.value.trim() },
          { id: 'transferencia', number: cfgBankNumber.value.trim() },
          { id: 'otro', number: cfgOtherNumber.value.trim() }
        ]
      }
    });
    showToast('Números de pago actualizados para el carrito de compras.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// --- FINANCE & DAILY PROFIT/LOSS ---
async function loadFinance() {
  const days = daysRangeSelect.value;
  const [report, expData] = await Promise.all([
    adminApi(`/api/analytics/daily?days=${encodeURIComponent(days)}`),
    adminApi('/api/expenses')
  ]);
  state.expenses = expData.expenses || [];
  renderKPIs(report);
  renderDailyChart(report.days || []);
  renderDailyTable(report.days || []);
  renderExpensesTable();
}

function renderKPIs(report) {
  const t = report.totals;
  const netClass = t.netProfit >= 0 ? 'text-success' : 'text-danger';
  kpiGrid.innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Balance Neto del Período</div>
      <div class="kpi-value ${netClass}">${t.netProfit >= 0 ? '+' : ''}${formatMoney(t.netProfit)}</div>
      <div class="kpi-sub">${t.netProfit >= 0 ? 'Ganancia neta acumulada' : 'Pérdida neta acumulada'}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Ingresos por Ventas</div>
      <div class="kpi-value">${formatMoney(t.revenue)}</div>
      <div class="kpi-sub">${t.ordersCount} pedidos válidos · Costo: ${formatMoney(t.productCost)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Pérdidas y Gastos Registrados</div>
      <div class="kpi-value text-danger">${formatMoney(t.expensesAndLosses)}</div>
      <div class="kpi-sub">Merma, devoluciones y gastos operativos</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Catálogo y Clientes</div>
      <div class="kpi-value">${report.counts.products} / ${report.counts.customers}</div>
      <div class="kpi-sub">${report.counts.products} productos · ${report.counts.customers} clientes</div>
    </div>
  `;
}

function renderDailyChart(days) {
  if (!days.length) {
    dailyChart.innerHTML = '<div class="empty-state">No hay movimientos registrados todavía.</div>';
    return;
  }

  const maxAbs = Math.max(
    10,
    ...days.map((d) => Math.max(Math.abs(d.netProfit), d.revenue, d.expensesAndLosses))
  );

  const barGroupWidth = Math.max(58, Math.min(92, Math.floor(860 / days.length)));
  const width = Math.max(640, days.length * barGroupWidth + 60);
  const height = 260;
  const zeroY = 175;
  const maxUpHeight = 140;
  const maxDownHeight = 58;

  const barsSvg = days
    .map((d, idx) => {
      const x = 40 + idx * barGroupWidth;
      const revH = Math.round((d.revenue / maxAbs) * maxUpHeight);
      const revY = zeroY - revH;

      let netBar = '';
      if (d.netProfit >= 0) {
        const netH = Math.round((d.netProfit / maxAbs) * maxUpHeight);
        const netY = zeroY - netH;
        netBar = `
          <rect x="${x + 24}" y="${netY}" width="18" height="${Math.max(netH, d.netProfit > 0 ? 3 : 0)}" rx="4" fill="#059669">
            <title>${d.date} · Ganancia neta: ${formatMoney(d.netProfit)}</title>
          </rect>
          ${d.netProfit > 0 ? `<text x="${x + 33}" y="${netY - 5}" text-anchor="middle" font-size="10" font-weight="700" fill="#059669">+${Math.round(d.netProfit)}</text>` : ''}
        `;
      } else {
        const lossH = Math.round((Math.abs(d.netProfit) / maxAbs) * maxDownHeight);
        netBar = `
          <rect x="${x + 24}" y="${zeroY}" width="18" height="${Math.max(lossH, 4)}" rx="4" fill="#dc2626">
            <title>${d.date} · Pérdida neta: ${formatMoney(d.netProfit)}</title>
          </rect>
          <text x="${x + 33}" y="${zeroY + Math.max(lossH, 4) + 12}" text-anchor="middle" font-size="10" font-weight="700" fill="#dc2626">-${Math.round(Math.abs(d.netProfit))}</text>
        `;
      }

      const shortDate = d.date.slice(5).split('-').reverse().join('/');
      return `
        <g>
          <rect x="${x + 4}" y="${revY}" width="16" height="${Math.max(revH, d.revenue > 0 ? 3 : 0)}" rx="4" fill="#2563eb" opacity="0.85">
            <title>${d.date} · Ingresos: ${formatMoney(d.revenue)}</title>
          </rect>
          ${netBar}
          <text x="${x + 22}" y="${height - 8}" text-anchor="middle" font-size="11" fill="#64748b">${shortDate}</text>
        </g>
      `;
    })
    .join('');

  dailyChart.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" style="min-width:${Math.min(width, 620)}px;">
      <line x1="20" y1="${zeroY}" x2="${width - 15}" y2="${zeroY}" stroke="#cbd5e1" stroke-width="1.5" />
      <text x="18" y="${zeroY + 4}" text-anchor="end" font-size="10" fill="#94a3b8">S/ 0</text>
      ${barsSvg}
    </svg>
  `;
}

function renderDailyTable(days) {
  const reversed = [...days].reverse();
  if (!reversed.length) {
    dailyTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">Sin datos diarios.</td></tr>';
    return;
  }

  dailyTableBody.innerHTML = reversed
    .map((d) => {
      const cls = d.netProfit > 0 ? 'text-success' : d.netProfit < 0 ? 'text-danger' : 'text-muted';
      const prefix = d.netProfit > 0 ? '+' : '';
      return `
        <tr>
          <td><strong>${formatDate(d.date)}</strong></td>
          <td>${d.ordersCount}</td>
          <td>${formatMoney(d.revenue)}</td>
          <td>${formatMoney(d.productCost)}</td>
          <td class="${d.expensesAndLosses > 0 ? 'text-danger' : 'text-muted'}">${formatMoney(d.expensesAndLosses)}</td>
          <td class="${cls}"><strong>${prefix}${formatMoney(d.netProfit)}</strong></td>
        </tr>`;
    })
    .join('');
}

function renderExpensesTable() {
  if (!state.expenses.length) {
    expensesTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">No hay pérdidas ni gastos registrados.</td></tr>';
    return;
  }

  expensesTableBody.innerHTML = state.expenses
    .map(
      (e) => `
      <tr>
        <td>${formatDate(e.date)}</td>
        <td><span class="status-badge ${e.type === 'perdida' ? 'status-cancelado' : 'status-pendiente'}">${escapeHtml(e.type)}</span></td>
        <td>${escapeHtml(e.category)}</td>
        <td>${escapeHtml(e.description || '—')}</td>
        <td class="text-danger"><strong>-${formatMoney(e.amount)}</strong></td>
        <td>
          <button type="button" class="btn btn-danger btn-sm" data-del-exp="${escapeHtml(e.id)}">Eliminar</button>
        </td>
      </tr>`
    )
    .join('');

  expensesTableBody.querySelectorAll('[data-del-exp]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-del-exp');
      try {
        await adminApi(`/api/expenses/${encodeURIComponent(id)}`, { method: 'DELETE' });
        showToast('Registro eliminado.', 'success');
        await loadFinance();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

daysRangeSelect.addEventListener('change', loadFinance);

expenseForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await adminApi('/api/expenses', {
      method: 'POST',
      body: {
        date: expDate.value,
        type: expType.value,
        category: expCategory.value.trim(),
        amount: Number(expAmount.value),
        description: expDescription.value.trim()
      }
    });
    expCategory.value = '';
    expAmount.value = '';
    expDescription.value = '';
    showToast('Pérdida/gasto registrado en el balance diario.', 'success');
    await loadFinance();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// --- PRODUCTS: PUBLISH, UPLOAD ANY FORMAT, REFERENCES & DETAILS ---
function addReferenceRow(value = '') {
  const row = document.createElement('div');
  row.className = 'dynamic-row';
  row.innerHTML = `
    <input type="text" class="ref-input" placeholder="Ej. Proveedor XYZ / Modelo 2026 / Código alterno" value="${escapeHtml(value)}" />
    <button type="button" class="btn btn-danger btn-sm">✕</button>
  `;
  row.querySelector('button').addEventListener('click', () => row.remove());
  referencesList.appendChild(row);
}

function addDetailRow(label = '', value = '') {
  const row = document.createElement('div');
  row.className = 'dynamic-row';
  row.innerHTML = `
    <input type="text" class="detail-label" placeholder="Característica (ej. Material, Garantía)" value="${escapeHtml(label)}" />
    <input type="text" class="detail-value" placeholder="Valor (ej. Acero inoxidable, 1 año)" value="${escapeHtml(value)}" />
    <button type="button" class="btn btn-danger btn-sm">✕</button>
  `;
  row.querySelector('button').addEventListener('click', () => row.remove());
  detailsList.appendChild(row);
}

addRefBtn.addEventListener('click', () => addReferenceRow());
addDetailBtn.addEventListener('click', () => addDetailRow());

// Initialize with one empty row each
addReferenceRow();
addDetailRow();

function renderUploadPreview(media) {
  if (!media || !media.url) {
    uploadPreview.classList.add('hidden');
    uploadPreview.innerHTML = '';
    return;
  }
  uploadPreview.classList.remove('hidden');
  const thumb =
    media.kind === 'image'
      ? `<img src="${escapeHtml(media.url)}" alt="Vista previa" />`
      : `<div style="font-size:2rem;">${media.kind === 'video' ? '🎬' : media.kind === 'pdf' ? '📄' : media.kind === 'audio' ? '🎵' : '📎'}</div>`;

  uploadPreview.innerHTML = `
    ${thumb}
    <div style="flex:1;min-width:0;">
      <div style="font-weight:700;font-size:0.9rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(media.fileName || media.url)}</div>
      <div class="text-muted" style="font-size:0.78rem;">Formato detectado: <strong>${escapeHtml(media.kind || 'archivo')}</strong></div>
    </div>
    <button type="button" id="clearUploadBtn" class="btn btn-danger btn-sm">Quitar</button>
  `;
  document.getElementById('clearUploadBtn')?.addEventListener('click', () => {
    state.uploadedMedia = null;
    prodFileInput.value = '';
    renderUploadPreview(null);
  });
}

async function uploadSelectedFile(file) {
  if (!file) return;
  try {
    showToast(`Subiendo ${file.name}...`);
    const res = await fetch('/api/upload', {
      method: 'POST',
      headers: {
        ...adminHeaders(),
        'X-File-Name': encodeURIComponent(file.name),
        'Content-Type': file.type || 'application/octet-stream'
      },
      body: file
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al subir archivo.');
    state.uploadedMedia = data;
    prodMediaUrl.value = '';
    renderUploadPreview(data);
    showToast(`Archivo "${file.name}" cargado correctamente.`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

uploadDropzone.addEventListener('click', () => prodFileInput.click());
uploadDropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    prodFileInput.click();
  }
});
prodFileInput.addEventListener('change', (e) => {
  if (e.target.files?.[0]) uploadSelectedFile(e.target.files[0]);
});
uploadDropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  uploadDropzone.classList.add('dragover');
});
uploadDropzone.addEventListener('dragleave', () => uploadDropzone.classList.remove('dragover'));
uploadDropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  uploadDropzone.classList.remove('dragover');
  if (e.dataTransfer?.files?.[0]) uploadSelectedFile(e.dataTransfer.files[0]);
});

function resetProductForm() {
  prodId.value = '';
  productForm.reset();
  prodStock.value = '10';
  state.uploadedMedia = null;
  renderUploadPreview(null);
  referencesList.innerHTML = '';
  detailsList.innerHTML = '';
  addReferenceRow();
  addDetailRow();
  productFormTitle.textContent = 'Publicar Nuevo Producto';
  saveProductBtn.textContent = 'Publicar Producto';
  cancelEditBtn.classList.add('hidden');
}

cancelEditBtn.addEventListener('click', resetProductForm);

productForm.addEventListener('submit', async (e) => {
  e.preventDefault();

  const references = Array.from(referencesList.querySelectorAll('.ref-input'))
    .map((el) => el.value.trim())
    .filter(Boolean);

  const details = Array.from(detailsList.querySelectorAll('.dynamic-row'))
    .map((row) => ({
      label: row.querySelector('.detail-label')?.value.trim() || '',
      value: row.querySelector('.detail-value')?.value.trim() || ''
    }))
    .filter((d) => d.label && d.value);

  let media = state.uploadedMedia;
  const externalUrl = prodMediaUrl.value.trim();
  if (!media && externalUrl) {
    media = {
      url: externalUrl,
      fileName: externalUrl.split('/').pop()?.split('?')[0] || 'archivo-externo'
    };
  }

  const payload = {
    name: prodName.value.trim(),
    category: prodCategory.value.trim(),
    price: Number(prodPrice.value),
    cost: Number(prodCost.value),
    stock: Number(prodStock.value),
    referenceCode: prodRefCode.value.trim(),
    description: prodDescription.value.trim(),
    references,
    details,
    media
  };

  try {
    const editingId = prodId.value;
    if (editingId) {
      await adminApi(`/api/products/${encodeURIComponent(editingId)}`, {
        method: 'PUT',
        body: payload
      });
      showToast('Producto actualizado correctamente.', 'success');
    } else {
      await adminApi('/api/products', {
        method: 'POST',
        body: payload
      });
      showToast('¡Producto publicado en la tienda!', 'success');
    }
    resetProductForm();
    await Promise.all([loadProducts(), loadFinance()]);
  } catch (err) {
    showToast(err.message, 'error');
  }
});

async function loadProducts() {
  const data = await adminApi('/api/products');
  state.products = data.products || [];
  renderAdminProducts();
}

function renderAdminProducts() {
  if (!state.products.length) {
    adminProductsBody.innerHTML = '<tr><td colspan="7" class="empty-state">No hay productos publicados.</td></tr>';
    return;
  }

  adminProductsBody.innerHTML = state.products
    .map((p) => {
      const margin = Number((p.price - (p.cost || 0)).toFixed(2));
      return `
        <tr>
          <td>
            <div style="font-weight:700;">${escapeHtml(p.name)}</div>
            <small class="text-muted">${escapeHtml(p.category || 'General')}</small>
          </td>
          <td><span class="ref-tag">${escapeHtml(p.referenceCode || '—')}</span></td>
          <td><span class="ref-tag">${escapeHtml(p.media?.kind || 'image')}</span></td>
          <td>
            <div><strong>${formatMoney(p.price)}</strong></div>
            <small class="text-muted">Costo: ${formatMoney(p.cost)} · Margen: <span class="text-success">+${formatMoney(margin)}</span></small>
          </td>
          <td><strong>${p.stock}</strong></td>
          <td>
            ${p.ratingCount
          ? `<span class="stars">${renderStars(p.avgRating)}</span> <small>(${p.avgRating} / ${p.ratingCount})</small>`
          : '<small class="text-muted">Sin reseñas</small>'
        }
          </td>
          <td>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn btn-secondary btn-sm" data-edit-prod="${escapeHtml(p.id)}">Editar</button>
              <button type="button" class="btn btn-danger btn-sm" data-del-prod="${escapeHtml(p.id)}">Eliminar</button>
            </div>
          </td>
        </tr>`;
    })
    .join('');

  adminProductsBody.querySelectorAll('[data-edit-prod]').forEach((btn) => {
    btn.addEventListener('click', () => startEditProduct(btn.getAttribute('data-edit-prod')));
  });

  adminProductsBody.querySelectorAll('[data-del-prod]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-del-prod');
      if (!confirm('¿Eliminar este producto del catálogo?')) return;
      try {
        await adminApi(`/api/products/${encodeURIComponent(id)}`, { method: 'DELETE' });
        showToast('Producto eliminado.', 'success');
        await Promise.all([loadProducts(), loadFinance()]);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function startEditProduct(id) {
  const p = state.products.find((item) => item.id === id);
  if (!p) return;
  prodId.value = p.id;
  prodName.value = p.name;
  prodCategory.value = p.category || '';
  prodPrice.value = p.price;
  prodCost.value = p.cost ?? 0;
  prodStock.value = p.stock;
  prodRefCode.value = p.referenceCode || '';
  prodDescription.value = p.description || '';
  prodMediaUrl.value = '';
  state.uploadedMedia = p.media || null;
  renderUploadPreview(state.uploadedMedia);

  referencesList.innerHTML = '';
  if (p.references && p.references.length) {
    p.references.forEach((r) => addReferenceRow(r));
  } else {
    addReferenceRow();
  }

  detailsList.innerHTML = '';
  if (p.details && p.details.length) {
    p.details.forEach((d) => addDetailRow(d.label, d.value));
  } else {
    addDetailRow();
  }

  productFormTitle.textContent = `Editando: ${p.name}`;
  saveProductBtn.textContent = 'Guardar Cambios';
  cancelEditBtn.classList.remove('hidden');
  productForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// --- ORDERS ---
async function loadOrders() {
  const data = await adminApi('/api/orders');
  state.orders = data.orders || [];
  renderAdminOrders();
}

function openAdminReceiptModal(order) {
  const receipt = order?.paymentReceipt;
  if (!receipt?.url) return;
  adminReceiptTitle.textContent = `Factura / Comprobante — Pedido ${order.id}`;
  const url = escapeHtml(receipt.url);
  const metaHtml = `
    <div style="margin-bottom:12px;padding:10px;background:var(--surface-alt);border:1px solid var(--border);border-radius:10px;font-size:0.86rem;text-align:left;">
      <div><strong>Cliente:</strong> ${escapeHtml(order.customerName)} (${escapeHtml(order.customerPhone)})</div>
      <div><strong>Método de pago:</strong> ${escapeHtml(order.paymentMethodName || 'Yape')} ${order.paymentNumber ? `→ ${escapeHtml(order.paymentNumber)}` : ''}</div>
      ${order.paymentReference ? `<div><strong>N° Operación:</strong> ${escapeHtml(order.paymentReference)}</div>` : ''}
      <div><strong>Total del pedido:</strong> ${formatMoney(order.totalRevenue)}</div>
    </div>`;

  if (receipt.kind === 'pdf' || url.toLowerCase().endsWith('.pdf')) {
    adminReceiptBody.innerHTML = `
      ${metaHtml}
      <div style="padding:20px;">
        <p style="font-size:2.5rem;margin:0 0 8px;">📄</p>
        <p style="font-weight:700;margin:0 0 12px;">${escapeHtml(receipt.fileName || 'Factura PDF')}</p>
        <a href="${url}" target="_blank" rel="noopener" class="btn btn-primary">Abrir Factura / Comprobante PDF</a>
      </div>`;
  } else {
    adminReceiptBody.innerHTML = `
      ${metaHtml}
      <img src="${url}" alt="Factura de pago" style="max-height:58vh;margin:0 auto;border-radius:10px;border:1px solid var(--border);" />
      <div style="margin-top:12px;">
        <a href="${url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Abrir imagen original en nueva pestaña</a>
      </div>`;
  }
  adminReceiptDialog.showModal();
}

function renderAdminOrders() {
  if (!state.orders.length) {
    adminOrdersBody.innerHTML = '<tr><td colspan="6" class="empty-state">Aún no hay pedidos registrados.</td></tr>';
    return;
  }

  adminOrdersBody.innerHTML = state.orders
    .map((o) => {
      const itemsText = o.items
        .map((i) => `<div>${i.quantity}× ${escapeHtml(i.name)} <small class="text-muted">(${formatMoney(i.unitPrice)})</small></div>`)
        .join('');

      const payMethod = o.paymentMethodName || 'Yape';
      const payNum = o.paymentNumber ? `<div class="text-muted" style="font-size:0.76rem;">A: ${escapeHtml(o.paymentNumber)}</div>` : '';
      const payRef = o.paymentReference ? `<div style="margin-top:3px;"><span class="ref-tag">Op: ${escapeHtml(o.paymentReference)}</span></div>` : '';

      let receiptBadge = `<div class="text-muted" style="font-size:0.78rem;margin-top:4px;">Sin factura adjunta</div>`;
      if (o.paymentReceipt?.url) {
        const isImg = o.paymentReceipt.kind === 'image';
        receiptBadge = `
          <div style="margin-top:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${isImg ? `<img src="${escapeHtml(o.paymentReceipt.url)}" alt="Factura" style="width:42px;height:42px;object-fit:cover;border-radius:6px;border:1px solid var(--border);cursor:pointer;" data-view-receipt="${escapeHtml(o.id)}" />` : ''}
            <button type="button" class="btn btn-primary btn-sm" data-view-receipt="${escapeHtml(o.id)}" style="padding:5px 9px;font-size:0.76rem;">
              🧾 Ver factura de pago
            </button>
          </div>`;
      }

      const deliveryWaMsg = `Hola ${o.customerName}, hemos recibido y verificado tu factura/comprobante de pago por ${payMethod} del pedido ${o.id} (${formatMoney(o.totalRevenue)}). Nos comunicamos contigo para coordinar la entrega de tu producto.`;

      return `
        <tr>
          <td>
            <div><strong>${escapeHtml(o.id)}</strong></div>
            <small class="text-muted">${formatDate(o.date || o.createdAt)}</small>
          </td>
          <td>
            <div><strong>${escapeHtml(o.customerName)}</strong></div>
            <div style="font-size:0.82rem;color:var(--text-muted);">${escapeHtml(o.customerPhone)}</div>
          </td>
          <td>${itemsText}</td>
          <td>
            <div><strong>💳 ${escapeHtml(payMethod)}</strong></div>
            ${payNum}
            ${payRef}
            ${receiptBadge}
          </td>
          <td>
            <div><strong>${formatMoney(o.totalRevenue)}</strong></div>
            <small class="text-success">Ganancia: +${formatMoney(o.grossProfit)}</small>
          </td>
          <td>
            <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-start;">
              <select class="select-input" data-order-status="${escapeHtml(o.id)}" style="width:100%;">
                ${['pendiente', 'confirmado', 'entregado', 'cancelado']
          .map((s) => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${s}</option>`)
          .join('')}
              </select>
              <a href="${whatsappLink(o.customerPhone, deliveryWaMsg)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm" style="width:100%;justify-content:center;font-size:0.76rem;padding:5px 8px;">
                💬 Confirmar pago y entregar
              </a>
            </div>
          </td>
        </tr>`;
    })
    .join('');

  adminOrdersBody.querySelectorAll('[data-view-receipt]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-view-receipt');
      const ord = state.orders.find((o) => o.id === id);
      if (ord) openAdminReceiptModal(ord);
    });
  });

  adminOrdersBody.querySelectorAll('[data-order-status]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const id = sel.getAttribute('data-order-status');
      try {
        await adminApi(`/api/orders/${encodeURIComponent(id)}/status`, {
          method: 'PATCH',
          body: { status: sel.value }
        });
        showToast(`Pedido ${id} actualizado a "${sel.value}".`, 'success');
        await Promise.all([loadFinance(), loadProducts(), loadCustomers()]);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

// --- CUSTOMERS ---
async function loadCustomers() {
  const data = await adminApi('/api/customers');
  state.customers = data.customers || [];
  renderAdminCustomers();
}

function renderAdminCustomers() {
  if (!state.customers.length) {
    adminCustomersBody.innerHTML = '<tr><td colspan="5" class="empty-state">No hay clientes registrados todavía.</td></tr>';
    return;
  }

  adminCustomersBody.innerHTML = state.customers
    .map(
      (c) => `
      <tr>
        <td>
          <div><strong>${escapeHtml(c.name)}</strong></div>
          ${c.username ? `<small class="ref-tag">@${escapeHtml(c.username)}</small>` : ''}
        </td>
        <td>${escapeHtml(c.phone)}</td>
        <td>${c.ordersCount}</td>
        <td><strong>${formatMoney(c.totalSpent)}</strong></td>
        <td>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <a href="${whatsappLink(c.phone, `Hola ${c.name}, gracias por registrarte en nuestra tienda.`)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">
              💬 WhatsApp
            </a>
            <button type="button" class="btn btn-danger btn-sm" data-del-cust="${escapeHtml(c.id)}">Eliminar</button>
          </div>
        </td>
      </tr>`
    )
    .join('');

  adminCustomersBody.querySelectorAll('[data-del-cust]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-del-cust');
      const customer = state.customers.find((c) => c.id === id);
      const label = customer ? `"${customer.name}"` : 'este cliente';
      if (!confirm(`¿Eliminar a ${label}? Sus pedidos anteriores se conservarán en el historial.`)) return;
      try {
        await adminApi(`/api/customers/${encodeURIComponent(id)}`, { method: 'DELETE' });
        showToast('Cliente eliminado.', 'success');
        await Promise.all([loadCustomers(), loadFinance()]);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

// Init
initThemeToggle();
initPasswordToggles();
checkSession();

