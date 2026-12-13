import {
  apiRequest,
  enableDialogLightDismiss,
  escapeHtml,
  formatDate,
  formatMoney,
  initPasswordToggles,
  initThemeToggle,
  renderMediaPreview,
  renderStars,
  showToast,
  whatsappLink
} from './api.js';

const STORAGE_CUSTOMER_KEY = 'eliu_customer_v1';
const STORAGE_TOKEN_KEY = 'eliu_customer_token_v1';
const STORAGE_CART_KEY = 'eliu_cart_v1';

const state = {
  products: [],
  activeCategory: 'Todos',
  search: '',
  sort: 'newest',
  customer: loadJson(STORAGE_CUSTOMER_KEY, null),
  customerToken: localStorage.getItem(STORAGE_TOKEN_KEY) || '',
  cart: loadJson(STORAGE_CART_KEY, []),
  customerOrders: [],
  purchasedProductIds: new Set(),
  ratingsByProduct: {},
  pendingProductId: null,
  selectedStars: 5,
  paymentConfig: null,
  selectedPaymentMethodId: 'yape',
  uploadedReceipt: null
};

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveCustomerSession(customer, token = '') {
  state.customer = customer;
  state.customerToken = customer ? token : '';
  if (customer && token) {
    localStorage.setItem(STORAGE_CUSTOMER_KEY, JSON.stringify(customer));
    localStorage.setItem(STORAGE_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(STORAGE_CUSTOMER_KEY);
    localStorage.removeItem(STORAGE_TOKEN_KEY);
  }
  updateHeaderCustomerUI();
}

function customerApi(url, options = {}) {
  return apiRequest(url, {
    ...options,
    headers: {
      ...(options.headers || {}),
      ...(state.customerToken ? { 'X-Customer-Token': state.customerToken } : {})
    }
  });
}

function saveCart() {
  localStorage.setItem(STORAGE_CART_KEY, JSON.stringify(state.cart));
  updateCartUI();
}

// DOM refs
const searchInput = document.getElementById('searchInput');
const categoryPills = document.getElementById('categoryPills');
const sortSelect = document.getElementById('sortSelect');
const productsGrid = document.getElementById('productsGrid');
const customerBtn = document.getElementById('customerBtn');
const myOrdersBtn = document.getElementById('myOrdersBtn');
const cartBtn = document.getElementById('cartBtn');
const cartCount = document.getElementById('cartCount');

const registerDialog = document.getElementById('registerDialog');
const authModalTitle = document.getElementById('authModalTitle');
const accountProfileView = document.getElementById('accountProfileView');
const authFormsView = document.getElementById('authFormsView');
const profileName = document.getElementById('profileName');
const profileUsername = document.getElementById('profileUsername');
const profilePhone = document.getElementById('profilePhone');
const goToRegisterBtn = document.getElementById('goToRegisterBtn');
const goToLoginBtn = document.getElementById('goToLoginBtn');
const registerForm = document.getElementById('registerForm');
const customerLoginForm = document.getElementById('customerLoginForm');
const custNameInput = document.getElementById('custName');
const custPhoneInput = document.getElementById('custPhone');
const custUsernameInput = document.getElementById('custUsername');
const custPasswordInput = document.getElementById('custPassword');
const custPasswordConfirmInput = document.getElementById('custPasswordConfirm');
const acceptLegalTerms = document.getElementById('acceptLegalTerms');
const termsDialog = document.getElementById('termsDialog');
const privacyDialog = document.getElementById('privacyDialog');

initThemeToggle();
const loginUsernameInput = document.getElementById('loginUsername');
const loginPasswordInput = document.getElementById('loginPassword');
const logoutCustomerBtn = document.getElementById('logoutCustomerBtn');

const productDialog = document.getElementById('productDialog');
const detailTitle = document.getElementById('detailTitle');
const productDetailBody = document.getElementById('productDetailBody');

const ordersDialog = document.getElementById('ordersDialog');
const myOrdersBody = document.getElementById('myOrdersBody');

const rateDialog = document.getElementById('rateDialog');
const rateForm = document.getElementById('rateForm');
const rateProductId = document.getElementById('rateProductId');
const rateProductName = document.getElementById('rateProductName');
const rateComment = document.getElementById('rateComment');
const starPicker = document.getElementById('starPicker');

const cartDrawer = document.getElementById('cartDrawer');
const cartItemsEl = document.getElementById('cartItems');
const cartTotalEl = document.getElementById('cartTotal');
const cartCustomerSummary = document.getElementById('cartCustomerSummary');
const cartPaymentSection = document.getElementById('cartPaymentSection');
const paymentMethodPills = document.getElementById('paymentMethodPills');
const paymentDestinationBox = document.getElementById('paymentDestinationBox');
const paymentRefInput = document.getElementById('paymentRefInput');
const selectReceiptBtn = document.getElementById('selectReceiptBtn');
const receiptFileInput = document.getElementById('receiptFileInput');
const receiptPreviewBox = document.getElementById('receiptPreviewBox');
const checkoutBtn = document.getElementById('checkoutBtn');

const receiptViewDialog = document.getElementById('receiptViewDialog');
const receiptViewTitle = document.getElementById('receiptViewTitle');
const receiptViewBody = document.getElementById('receiptViewBody');

[registerDialog, productDialog, ordersDialog, rateDialog, cartDrawer, receiptViewDialog, termsDialog, privacyDialog]
  .filter(Boolean)
  .forEach(enableDialogLightDismiss);

document.querySelectorAll('[data-open-legal]').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const id = btn.getAttribute('data-open-legal');
    const dialog = document.getElementById(id);
    if (dialog && typeof dialog.showModal === 'function') {
      dialog.showModal();
    }
  });
});

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const id = btn.getAttribute('data-close');
    document.getElementById(id)?.close();
  });
});

function updateHeaderCustomerUI() {
  if (state.customer) {
    const firstName = state.customer.name.split(' ')[0];
    customerBtn.textContent = `👤 ${firstName}`;
    myOrdersBtn.classList.remove('hidden');
  } else {
    customerBtn.textContent = '👤 Iniciar sesión';
    myOrdersBtn.classList.add('hidden');
  }
}

async function verifyCustomerSession() {
  if (!state.customerToken) {
    if (state.customer) saveCustomerSession(null, '');
    return;
  }
  try {
    const data = await customerApi('/api/customers/session');
    if (data.authenticated && data.customer) {
      saveCustomerSession(data.customer, state.customerToken);
    } else {
      saveCustomerSession(null, '');
    }
  } catch {
    saveCustomerSession(null, '');
  }
}

async function fetchProducts() {
  const [prodData, payData] = await Promise.all([
    apiRequest('/api/products'),
    apiRequest('/api/payment-config').catch(() => ({ paymentConfig: null }))
  ]);
  state.products = prodData.products || [];
  if (payData.paymentConfig) {
    state.paymentConfig = payData.paymentConfig;
  }
  renderCategories();
  renderProducts();
  updateCartUI();
}

async function fetchCustomerOrders() {
  if (!state.customer || !state.customerToken) {
    state.customerOrders = [];
    state.purchasedProductIds = new Set();
    state.ratingsByProduct = {};
    return;
  }
  try {
    const data = await customerApi(`/api/customers/${encodeURIComponent(state.customer.id)}/orders`);
    state.customerOrders = data.orders || [];
    state.purchasedProductIds = new Set(data.purchasedProductIds || []);
    state.ratingsByProduct = data.ratingsByProduct || {};
  } catch {
    saveCustomerSession(null, '');
  }
}

function renderCategories() {
  const cats = ['Todos', ...Array.from(new Set(state.products.map((p) => p.category || 'General')))];
  if (!cats.includes(state.activeCategory)) state.activeCategory = 'Todos';

  categoryPills.innerHTML = cats
    .map(
      (cat) =>
        `<button type="button" class="pill ${cat === state.activeCategory ? 'active' : ''}" data-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`
    )
    .join('');

  categoryPills.querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeCategory = btn.getAttribute('data-cat');
      renderCategories();
      renderProducts();
    });
  });
}

function getFilteredProducts() {
  const q = state.search.trim().toLowerCase();
  let list = state.products.filter((p) => {
    if (state.activeCategory !== 'Todos' && (p.category || 'General') !== state.activeCategory) {
      return false;
    }
    if (!q) return true;
    const haystack = [
      p.name,
      p.category,
      p.referenceCode,
      p.description,
      ...(p.references || []),
      ...(p.details || []).map((d) => `${d.label} ${d.value}`)
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  if (state.sort === 'price-asc') list.sort((a, b) => a.price - b.price);
  else if (state.sort === 'price-desc') list.sort((a, b) => b.price - a.price);
  else if (state.sort === 'rating-desc') list.sort((a, b) => (b.avgRating || 0) - (a.avgRating || 0));
  else list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  return list;
}

function formatBadgeText(media) {
  const kind = media?.kind || 'image';
  if (kind === 'video') return '🎬 Video';
  if (kind === 'pdf') return '📄 PDF';
  if (kind === 'audio') return '🎵 Audio';
  if (kind === 'file') return '📎 Archivo';
  return '📷 Foto';
}

function renderProducts() {
  const list = getFilteredProducts();
  if (!list.length) {
    productsGrid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1;">
        <h3>No encontramos productos con ese criterio</h3>
        <p>Prueba otra búsqueda o categoría.</p>
      </div>`;
    return;
  }

  productsGrid.innerHTML = list
    .map((p) => {
      const stockClass = p.stock === 0 ? 'stock-out' : p.stock <= 5 ? 'stock-low' : 'stock-ok';
      const stockLabel = p.stock === 0 ? 'Agotado' : `${p.stock} disp.`;
      const ratingText = p.ratingCount
        ? `<span class="stars">${renderStars(p.avgRating)}</span> <strong>${p.avgRating}</strong> <span class="text-muted">(${p.ratingCount})</span>`
        : `<span class="text-muted">Sin calificaciones aún</span>`;

      return `
        <article class="product-card" data-id="${escapeHtml(p.id)}">
          <div class="product-media" data-action="detail">
            ${renderMediaPreview(p.media, p.name, true)}
            <span class="media-badge">${formatBadgeText(p.media)}</span>
            <span class="stock-badge ${stockClass}">${stockLabel}</span>
          </div>
          <div class="product-body">
            <div class="product-meta-row">
              <span>${escapeHtml(p.category || 'General')}</span>
              <span class="ref-tag">${escapeHtml(p.referenceCode || '')}</span>
            </div>
            <h3 class="product-title" data-action="detail">${escapeHtml(p.name)}</h3>
            <p class="product-desc">${escapeHtml(p.description || 'Sin descripción.')}</p>
            <div class="rating-row">${ratingText}</div>
            <div class="product-footer">
              <span class="price">${formatMoney(p.price)}</span>
              <div style="display:flex;gap:6px;">
                <button type="button" class="btn btn-secondary btn-sm" data-action="detail">Detalles</button>
                <button type="button" class="btn btn-primary btn-sm" data-action="add" ${p.stock === 0 ? 'disabled' : ''}>
                  + Carrito
                </button>
              </div>
            </div>
          </div>
        </article>`;
    })
    .join('');

  productsGrid.querySelectorAll('.product-card').forEach((card) => {
    const id = card.getAttribute('data-id');
    card.querySelectorAll('[data-action="detail"]').forEach((el) => {
      el.addEventListener('click', () => openProductDetail(id));
    });
    const addBtn = card.querySelector('[data-action="add"]');
    if (addBtn) {
      addBtn.addEventListener('click', () => handleAddToCart(id));
    }
  });
}

function openProductDetail(productId) {
  const p = state.products.find((item) => item.id === productId);
  if (!p) return;

  detailTitle.textContent = p.name;
  const canRate = state.customer && state.purchasedProductIds.has(p.id);
  const myRating = state.ratingsByProduct[p.id];

  const refsHtml =
    p.references && p.references.length
      ? `<ul class="ref-list">${p.references.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>`
      : `<p class="text-muted" style="margin:0;font-size:0.86rem;">Sin referencias adicionales.</p>`;

  const detailsHtml =
    p.details && p.details.length
      ? `<table class="specs-table">${p.details
          .map((d) => `<tr><td>${escapeHtml(d.label)}</td><td>${escapeHtml(d.value)}</td></tr>`)
          .join('')}</table>`
      : `<p class="text-muted" style="margin:0;font-size:0.86rem;">Sin especificaciones adicionales.</p>`;

  const reviewsHtml =
    p.ratings && p.ratings.length
      ? p.ratings
          .map(
            (r) => `
          <div class="review-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
              <strong>${escapeHtml(r.customerName)}</strong>
              <span class="stars">${renderStars(r.stars)}</span>
            </div>
            <p style="margin:0 0 4px;font-size:0.9rem;">${escapeHtml(r.comment || 'Calificación sin comentario.')}</p>
            <small class="text-muted">${formatDate(r.updatedAt || r.createdAt)}</small>
          </div>`
          )
          .join('')
      : `<p class="text-muted" style="margin:0;font-size:0.88rem;">Aún no hay reseñas para este producto.</p>`;

  productDetailBody.innerHTML = `
    <div class="detail-grid">
      <div>
        <div class="detail-media-box">
          ${renderMediaPreview(p.media, p.name, false)}
        </div>
        ${
          p.media?.url && p.media.kind !== 'image'
            ? `<div style="margin-top:8px;text-align:center;">
                <a href="${escapeHtml(p.media.url)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Abrir / Descargar archivo original</a>
              </div>`
            : ''
        }
      </div>

      <div>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
          <span class="pill active" style="cursor:default;padding:4px 10px;font-size:0.78rem;">${escapeHtml(p.category || 'General')}</span>
          <span class="ref-tag">${escapeHtml(p.referenceCode || '')}</span>
          <span class="text-muted" style="font-size:0.82rem;">Stock: <strong>${p.stock}</strong></span>
        </div>

        <div class="price" style="font-size:1.7rem;margin:6px 0 10px;">${formatMoney(p.price)}</div>

        <div class="rating-row" style="margin-bottom:12px;">
          ${
            p.ratingCount
              ? `<span class="stars" style="font-size:1.1rem;">${renderStars(p.avgRating)}</span> <strong>${p.avgRating} / 5</strong> <span class="text-muted">(${p.ratingCount} opiniones)</span>`
              : `<span class="text-muted">Sin calificaciones todavía</span>`
          }
        </div>

        <p style="margin:0 0 16px;font-size:0.94rem;">${escapeHtml(p.description || 'Sin descripción.')}</p>

        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button id="detailAddBtn" type="button" class="btn btn-primary" ${p.stock === 0 ? 'disabled' : ''}>
            🛒 Agregar al carrito
          </button>
          ${
            canRate
              ? `<button id="detailRateBtn" type="button" class="btn btn-secondary">
                  ⭐ ${myRating ? 'Editar mi calificación' : 'Calificar producto'}
                </button>`
              : ''
          }
        </div>
        ${
          !canRate
            ? `<p class="field-hint" style="margin-top:8px;">💡 Podrás calificar este producto una vez que lo compres.</p>`
            : ''
        }
      </div>
    </div>

    <div class="detail-section">
      <h4>Referencias del producto</h4>
      ${refsHtml}
    </div>

    <div class="detail-section">
      <h4>Detalles y especificaciones</h4>
      ${detailsHtml}
    </div>

    <div class="detail-section">
      <h4>Calificaciones de compradores (${p.ratingCount || 0})</h4>
      ${reviewsHtml}
    </div>
  `;

  document.getElementById('detailAddBtn')?.addEventListener('click', () => {
    productDialog.close();
    handleAddToCart(p.id);
  });

  document.getElementById('detailRateBtn')?.addEventListener('click', () => {
    productDialog.close();
    openRateDialog(p.id, p.name);
  });

  productDialog.showModal();
}

function handleAddToCart(productId) {
  const product = state.products.find((p) => p.id === productId);
  if (!product) return;
  if (product.stock <= 0) {
    showToast('Este producto está agotado.', 'error');
    return;
  }

  // Mandatory basic customer registration before adding to cart
  if (!state.customer) {
    state.pendingProductId = productId;
    openRegisterDialog();
    showToast('Regístrate con tu nombre y teléfono/WhatsApp para agregar productos al carrito.');
    return;
  }

  addProductToCartConfirmed(product);
}

function addProductToCartConfirmed(product) {
  const existing = state.cart.find((item) => item.productId === product.id);
  if (existing) {
    if (existing.quantity >= product.stock) {
      showToast(`Ya tienes el máximo disponible (${product.stock}) en tu carrito.`, 'error');
      return;
    }
    existing.quantity += 1;
  } else {
    state.cart.push({ productId: product.id, quantity: 1 });
  }
  saveCart();
  showToast(`"${product.name}" agregado al carrito.`, 'success');
}

function switchAuthMode(mode) {
  const isRegister = mode === 'register';
  authModalTitle.textContent = isRegister ? 'Crear Cuenta' : 'Iniciar Sesión';
  registerForm.classList.toggle('hidden', !isRegister);
  customerLoginForm.classList.toggle('hidden', isRegister);
  (isRegister ? custNameInput : loginUsernameInput).focus();
}

goToRegisterBtn.addEventListener('click', () => switchAuthMode('register'));
goToLoginBtn.addEventListener('click', () => switchAuthMode('login'));

function openRegisterDialog(defaultMode = 'login') {
  if (state.customer && state.customerToken) {
    authModalTitle.textContent = 'Mi Cuenta';
    accountProfileView.classList.remove('hidden');
    authFormsView.classList.add('hidden');
    profileName.textContent = state.customer.name;
    profileUsername.textContent = state.customer.username ? `@${state.customer.username}` : '';
    profilePhone.textContent = `Teléfono / WhatsApp: ${state.customer.phone}`;
    registerDialog.showModal();
  } else {
    accountProfileView.classList.add('hidden');
    authFormsView.classList.remove('hidden');
    registerDialog.showModal();
    switchAuthMode(defaultMode);
  }
}

async function handleAuthSuccess(customer, token, welcomeMsg) {
  saveCustomerSession(customer, token);
  await fetchCustomerOrders();
  registerForm.reset();
  customerLoginForm.reset();
  registerDialog.close();
  showToast(welcomeMsg, 'success');

  if (state.pendingProductId) {
    const prod = state.products.find((p) => p.id === state.pendingProductId);
    state.pendingProductId = null;
    if (prod) {
      addProductToCartConfirmed(prod);
      cartDrawer.showModal();
    }
  }
}

function slugifyUsernameFromName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 30);
}

let usernameManuallyEdited = false;

custNameInput.addEventListener('input', () => {
  if (!usernameManuallyEdited) {
    custUsernameInput.value = slugifyUsernameFromName(custNameInput.value);
  }
});

custUsernameInput.addEventListener('input', () => {
  usernameManuallyEdited = custUsernameInput.value.trim().length > 0;
});

registerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = custNameInput.value.trim();
  const phone = custPhoneInput.value.trim();
  const username = custUsernameInput.value.trim() || slugifyUsernameFromName(name);
  const password = custPasswordInput.value;
  const confirm = custPasswordConfirmInput.value;

  if (password !== confirm) {
    showToast('Las contraseñas no coinciden.', 'error');
    custPasswordConfirmInput.focus();
    return;
  }

  if (acceptLegalTerms && !acceptLegalTerms.checked) {
    showToast('Debes aceptar los Términos y Condiciones y la Política de Privacidad.', 'error');
    acceptLegalTerms.focus();
    return;
  }

  try {
    const data = await apiRequest('/api/customers/register', {
      method: 'POST',
      body: { name, phone, username, password }
    });
    usernameManuallyEdited = false;
    await handleAuthSuccess(data.customer, data.token, `¡Cuenta creada! Bienvenido, ${data.customer.name}.`);
  } catch (err) {
    showToast(err.message, 'error');
  }
});

customerLoginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = loginUsernameInput.value.trim();
  const password = loginPasswordInput.value;
  try {
    const data = await apiRequest('/api/customers/login', {
      method: 'POST',
      body: { username, password }
    });
    if (data.role === 'admin' && data.token) {
      sessionStorage.setItem('eliu_admin_token_v1', data.token);
      customerLoginForm.reset();
      registerDialog.close();
      showToast('Acceso administrador verificado. Abriendo panel...', 'success');
      window.location.href = '/admin';
      return;
    }
    await handleAuthSuccess(data.customer, data.token, `¡Hola de nuevo, ${data.customer.name}!`);
  } catch (err) {
    showToast(err.message, 'error');
  }
});

logoutCustomerBtn.addEventListener('click', async () => {
  try {
    await customerApi('/api/customers/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  saveCustomerSession(null, '');
  state.customerOrders = [];
  state.purchasedProductIds = new Set();
  state.ratingsByProduct = {};
  state.cart = [];
  saveCart();
  registerDialog.close();
  showToast('Sesión cerrada.');
});

function updateCartUI() {
  // Prune cart items that no longer exist
  state.cart = state.cart.filter((item) => state.products.some((p) => p.id === item.productId));

  const totalItems = state.cart.reduce((sum, i) => sum + i.quantity, 0);
  cartCount.textContent = String(totalItems);

  if (state.customer) {
    cartCustomerSummary.innerHTML = `Cliente: <strong>${escapeHtml(state.customer.name)}</strong> · ${escapeHtml(state.customer.phone)}`;
  } else {
    cartCustomerSummary.textContent = 'Debes registrarte para confirmar tu compra.';
  }

  if (!state.cart.length) {
    cartItemsEl.innerHTML = `
      <div class="empty-state">
        <p style="font-size:2rem;margin:0 0 8px;">🛒</p>
        <p style="margin:0;">Tu carrito está vacío.</p>
      </div>`;
    cartTotalEl.textContent = formatMoney(0);
    cartPaymentSection.classList.add('hidden');
    checkoutBtn.disabled = true;
    return;
  }

  cartPaymentSection.classList.remove('hidden');
  renderCartPaymentUI();

  let total = 0;
  cartItemsEl.innerHTML = state.cart
    .map((item) => {
      const p = state.products.find((prod) => prod.id === item.productId);
      if (!p) return '';
      const subtotal = p.price * item.quantity;
      total += subtotal;
      const thumb =
        p.media?.kind === 'image'
          ? `<img class="cart-thumb" src="${escapeHtml(p.media.url)}" alt="${escapeHtml(p.name)}" />`
          : `<div class="cart-thumb">${p.media?.kind === 'video' ? '🎬' : p.media?.kind === 'pdf' ? '📄' : '📎'}</div>`;

      return `
        <div class="cart-item" data-id="${escapeHtml(p.id)}">
          ${thumb}
          <div>
            <div style="font-weight:700;font-size:0.9rem;line-height:1.25;">${escapeHtml(p.name)}</div>
            <div class="text-muted" style="font-size:0.8rem;">${formatMoney(p.price)} c/u</div>
            <div style="display:flex;align-items:center;gap:8px;margin-top:6px;">
              <div class="qty-control">
                <button type="button" data-qty="-1">−</button>
                <span>${item.quantity}</span>
                <button type="button" data-qty="1">+</button>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" data-remove style="color:var(--danger);padding:4px 6px;">Eliminar</button>
            </div>
          </div>
          <div style="font-weight:800;font-size:0.95rem;">${formatMoney(subtotal)}</div>
        </div>`;
    })
    .join('');

  cartTotalEl.textContent = formatMoney(total);
  checkoutBtn.disabled = false;

  cartItemsEl.querySelectorAll('.cart-item').forEach((row) => {
    const id = row.getAttribute('data-id');
    row.querySelectorAll('[data-qty]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const delta = Number(btn.getAttribute('data-qty'));
        const item = state.cart.find((i) => i.productId === id);
        const prod = state.products.find((p) => p.id === id);
        if (!item || !prod) return;
        const nextQty = item.quantity + delta;
        if (nextQty <= 0) {
          state.cart = state.cart.filter((i) => i.productId !== id);
        } else if (nextQty > prod.stock) {
          showToast(`Solo hay ${prod.stock} unidades disponibles.`, 'error');
          return;
        } else {
          item.quantity = nextQty;
        }
        saveCart();
      });
    });
    row.querySelector('[data-remove]')?.addEventListener('click', () => {
      state.cart = state.cart.filter((i) => i.productId !== id);
      saveCart();
    });
  });
}

function renderCartPaymentUI() {
  const cfg = state.paymentConfig || {
    holderName: 'Negocios & S.R',
    storeWhatsapp: '+51 987 654 321',
    methods: [
      { id: 'yape', name: 'Yape', badge: '💜 Yape', number: '987 654 321', instructions: 'Yapea al número indicado y sube la captura o factura de pago.' },
      { id: 'plin', name: 'Plin', badge: '🩵 Plin', number: '987 654 321', instructions: 'Envía el pago por Plin al número indicado y adjunta tu comprobante.' },
      { id: 'transferencia', name: 'Transferencia Bancaria', badge: '🏦 Transferencia', number: '191-98765432-0-15', instructions: 'Transfiere a la cuenta en Soles y adjunta tu voucher o factura.' },
      { id: 'otro', name: 'Otro medio de pago', badge: '💳 Otro pago', number: '987 654 321', instructions: 'Realiza el pago al número indicado y sube tu comprobante.' }
    ]
  };

  if (!cfg.methods.some((m) => m.id === state.selectedPaymentMethodId)) {
    state.selectedPaymentMethodId = cfg.methods[0]?.id || 'yape';
  }

  paymentMethodPills.innerHTML = cfg.methods
    .map(
      (m) => `
      <button type="button" class="pill ${m.id === state.selectedPaymentMethodId ? 'active' : ''}" data-pay-method="${escapeHtml(m.id)}" style="padding:5px 10px;font-size:0.78rem;">
        ${escapeHtml(m.badge || m.name)}
      </button>`
    )
    .join('');

  paymentMethodPills.querySelectorAll('[data-pay-method]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedPaymentMethodId = btn.getAttribute('data-pay-method');
      renderCartPaymentUI();
    });
  });

  const activeMethod = cfg.methods.find((m) => m.id === state.selectedPaymentMethodId) || cfg.methods[0];
  paymentDestinationBox.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <div>
        <div style="font-size:0.75rem;color:#1e40af;font-weight:600;">Pagar por ${escapeHtml(activeMethod.name)} a:</div>
        <div style="font-size:1.05rem;font-weight:800;color:#0f172a;letter-spacing:0.01em;">${escapeHtml(activeMethod.number)}</div>
        <div style="font-size:0.76rem;color:#334155;">Titular: <strong>${escapeHtml(cfg.holderName)}</strong></div>
      </div>
      <button type="button" id="copyPayNumberBtn" class="btn btn-secondary btn-sm" style="padding:4px 9px;font-size:0.75rem;">
        📋 Copiar
      </button>
    </div>
    <div style="margin-top:6px;font-size:0.75rem;color:#475569;">${escapeHtml(activeMethod.instructions || '')}</div>
  `;

  document.getElementById('copyPayNumberBtn')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(activeMethod.number);
    showToast(`Número ${activeMethod.number} copiado.`, 'success');
  });

  renderReceiptPreviewBox();
}

function renderReceiptPreviewBox() {
  if (!state.uploadedReceipt) {
    receiptPreviewBox.classList.add('hidden');
    receiptPreviewBox.innerHTML = '';
    selectReceiptBtn.textContent = '📤 Subir factura / comprobante de pago';
    return;
  }
  receiptPreviewBox.classList.remove('hidden');
  selectReceiptBtn.textContent = '🔄 Cambiar factura / comprobante';

  const rec = state.uploadedReceipt;
  const previewSrc = escapeHtml(rec.localPreviewUrl || rec.url || '');
  const isPdf = rec.kind === 'pdf' || String(rec.fileName || '').toLowerCase().endsWith('.pdf');
  const isImage = !isPdf && Boolean(previewSrc);

  const visualPreviewHtml = isImage
    ? `<div style="background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:6px;text-align:center;">
        <img id="inlineCartReceiptImg" src="${previewSrc}" alt="Vista previa del comprobante" title="Haz clic para ampliar" style="width:100%;max-height:185px;object-fit:contain;border-radius:6px;cursor:zoom-in;margin:0 auto;" />
        <div class="text-muted" style="font-size:0.72rem;margin-top:4px;">Vista previa de la imagen que estás enviando (clic para ampliar)</div>
      </div>`
    : `<div style="background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:10px;text-align:center;">
        <div style="font-size:1.8rem;">📄</div>
        <div style="font-weight:600;font-size:0.78rem;">Documento PDF listo para enviar</div>
      </div>`;

  receiptPreviewBox.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
      <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
        ✅ <strong>${escapeHtml(rec.fileName)}</strong>
      </div>
      <div style="display:flex;gap:6px;flex-shrink:0;">
        <button type="button" id="previewCartReceiptBtn" class="btn btn-secondary btn-sm" style="padding:3px 8px;font-size:0.74rem;">🔍 Ampliar</button>
        <button type="button" id="removeCartReceiptBtn" class="btn btn-danger btn-sm" style="padding:3px 8px;font-size:0.74rem;">✕ Quitar</button>
      </div>
    </div>
    ${visualPreviewHtml}
  `;

  document.getElementById('inlineCartReceiptImg')?.addEventListener('click', () => {
    openReceiptViewer(state.uploadedReceipt, 'Vista previa de tu comprobante');
  });
  document.getElementById('previewCartReceiptBtn')?.addEventListener('click', () => {
    openReceiptViewer(state.uploadedReceipt, 'Vista previa de tu comprobante');
  });
  document.getElementById('removeCartReceiptBtn')?.addEventListener('click', () => {
    if (state.uploadedReceipt?.localPreviewUrl) {
      URL.revokeObjectURL(state.uploadedReceipt.localPreviewUrl);
    }
    state.uploadedReceipt = null;
    receiptFileInput.value = '';
    renderReceiptPreviewBox();
  });
}

function openReceiptViewer(receipt, titleText = 'Factura / Comprobante de Pago') {
  if (!receipt || !receipt.url) return;
  receiptViewTitle.textContent = titleText;
  const url = escapeHtml(receipt.url);
  if (receipt.kind === 'pdf' || url.toLowerCase().endsWith('.pdf')) {
    receiptViewBody.innerHTML = `
      <div style="padding:18px;">
        <p style="font-size:2.4rem;margin:0 0 8px;">📄</p>
        <p style="font-weight:700;margin:0 0 12px;">${escapeHtml(receipt.fileName || 'Factura PDF')}</p>
        <a href="${url}" target="_blank" rel="noopener" class="btn btn-primary">Abrir Factura / Comprobante PDF</a>
      </div>`;
  } else {
    receiptViewBody.innerHTML = `
      <img src="${url}" alt="Comprobante de pago" style="max-height:62vh;margin:0 auto;border-radius:10px;border:1px solid var(--border);" />
      <div style="margin-top:12px;">
        <a href="${url}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Abrir imagen en tamaño completo</a>
      </div>`;
  }
  receiptViewDialog.showModal();
}

selectReceiptBtn.addEventListener('click', () => {
  if (!state.customer || !state.customerToken) {
    cartDrawer.close();
    openRegisterDialog('login');
    showToast('Inicia sesión primero para adjuntar tu factura o comprobante de pago.');
    return;
  }
  receiptFileInput.click();
});

receiptFileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const localPreviewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : '';
  try {
    selectReceiptBtn.disabled = true;
    selectReceiptBtn.textContent = 'Subiendo comprobante...';
    const res = await fetch('/api/upload-receipt', {
      method: 'POST',
      headers: {
        ...(state.customerToken ? { 'X-Customer-Token': state.customerToken } : {}),
        'X-File-Name': encodeURIComponent(file.name),
        'Content-Type': file.type || 'application/octet-stream'
      },
      body: file
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al subir el comprobante.');
    if (state.uploadedReceipt?.localPreviewUrl) {
      URL.revokeObjectURL(state.uploadedReceipt.localPreviewUrl);
    }
    state.uploadedReceipt = { ...data, localPreviewUrl };
    renderReceiptPreviewBox();
    showToast('Factura / comprobante de pago adjuntado.', 'success');
  } catch (err) {
    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    showToast(err.message, 'error');
    renderReceiptPreviewBox();
  } finally {
    selectReceiptBtn.disabled = false;
  }
});

checkoutBtn.addEventListener('click', async () => {
  if (!state.customer) {
    cartDrawer.close();
    openRegisterDialog();
    return;
  }
  if (!state.cart.length) return;

  if (!state.uploadedReceipt) {
    showToast('Por favor sube la captura o factura de tu pago antes de confirmar la compra.', 'error');
    selectReceiptBtn.focus();
    return;
  }

  checkoutBtn.disabled = true;
  checkoutBtn.textContent = 'Enviando pago y pedido...';
  try {
    const data = await customerApi('/api/orders', {
      method: 'POST',
      body: {
        items: state.cart,
        paymentMethodId: state.selectedPaymentMethodId,
        paymentReference: paymentRefInput.value.trim(),
        paymentReceipt: state.uploadedReceipt
      }
    });
    state.cart = [];
    state.uploadedReceipt = null;
    paymentRefInput.value = '';
    receiptFileInput.value = '';
    saveCart();
    cartDrawer.close();
    await Promise.all([fetchProducts(), fetchCustomerOrders()]);
    showToast(`¡Compra y factura de pago enviadas! Pedido ${data.order.id}.`, 'success');
    openMyOrdersDialog();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    checkoutBtn.disabled = false;
    checkoutBtn.textContent = '✅ Enviar Pago y Confirmar Compra';
  }
});

async function openMyOrdersDialog() {
  if (!state.customer) {
    openRegisterDialog();
    return;
  }
  await fetchCustomerOrders();

  if (!state.customerOrders.length) {
    myOrdersBody.innerHTML = `
      <div class="empty-state">
        <p style="font-size:2rem;margin:0 0 8px;">📦</p>
        <p style="margin:0;">Aún no has realizado compras. Agrega productos al carrito para empezar.</p>
      </div>`;
    ordersDialog.showModal();
    return;
  }

  const storePhone = state.paymentConfig?.storeWhatsapp || '+51 987 654 321';

  myOrdersBody.innerHTML = state.customerOrders
    .map((order) => {
      const payLabel = order.paymentMethodName
        ? `${order.paymentMethodName} (${order.paymentNumber || ''})`
        : 'Pago registrado';
      const refLabel = order.paymentReference ? ` · Op: ${order.paymentReference}` : '';
      const waMsg = `Hola, soy ${order.customerName} (${order.customerPhone}). Ya realicé el pago de mi pedido ${order.id} por ${formatMoney(order.totalRevenue)} mediante ${payLabel}${refLabel} y envié mi factura/comprobante en el sistema. Quedo atento para coordinar la entrega de:\n${order.items
        .map((i) => `- ${i.quantity}x ${i.name}`)
        .join('\n')}`;

      const itemsHtml = order.items
        .map((item) => {
          const existing = state.ratingsByProduct[item.productId];
          const canRate = order.status !== 'cancelado';
          return `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border);flex-wrap:wrap;">
              <div>
                <strong>${escapeHtml(item.name)}</strong>
                <div class="text-muted" style="font-size:0.82rem;">
                  ${item.quantity} × ${formatMoney(item.unitPrice)} · Ref: ${escapeHtml(item.referenceCode || 'N/A')}
                </div>
                ${
                  existing
                    ? `<div style="font-size:0.82rem;margin-top:2px;">Tu calificación: <span class="stars">${renderStars(existing.stars)}</span></div>`
                    : ''
                }
              </div>
              ${
                canRate
                  ? `<button type="button" class="btn btn-secondary btn-sm" data-rate-id="${escapeHtml(item.productId)}" data-rate-name="${escapeHtml(item.name)}">
                      ⭐ ${existing ? 'Editar calificación' : 'Calificar'}
                    </button>`
                  : ''
              }
            </div>`;
        })
        .join('');

      const receiptHtml = order.paymentReceipt?.url
        ? `<button type="button" class="btn btn-secondary btn-sm" data-view-order-receipt="${escapeHtml(order.id)}">
            🧾 Ver mi factura / comprobante enviado
          </button>`
        : `<span class="text-muted" style="font-size:0.82rem;">Sin comprobante adjunto</span>`;

      return `
        <div class="card" style="margin-bottom:14px;padding:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap;">
            <div>
              <strong>Pedido ${escapeHtml(order.id)}</strong>
              <span class="text-muted" style="margin-left:8px;font-size:0.84rem;">${formatDate(order.date || order.createdAt)}</span>
            </div>
            <span class="status-badge status-${escapeHtml(order.status)}">${escapeHtml(order.status)}</span>
          </div>

          <div style="background:var(--surface-alt);border:1px solid var(--border);border-radius:9px;padding:8px 12px;margin-bottom:10px;font-size:0.83rem;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div>
              💳 <strong>${escapeHtml(order.paymentMethodName || 'Yape')}</strong>
              ${order.paymentNumber ? `<span class="text-muted">→ ${escapeHtml(order.paymentNumber)}</span>` : ''}
              ${order.paymentReference ? `<span class="ref-tag" style="margin-left:6px;">Op: ${escapeHtml(order.paymentReference)}</span>` : ''}
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              ${receiptHtml}
              <button type="button" class="btn btn-ghost btn-sm" data-reupload-receipt="${escapeHtml(order.id)}" style="font-size:0.78rem;">
                📤 ${order.paymentReceipt?.url ? 'Actualizar factura' : 'Subir factura'}
              </button>
            </div>
          </div>

          <div>${itemsHtml}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;flex-wrap:wrap;gap:10px;">
            <strong>Total pagado: ${formatMoney(order.totalRevenue)}</strong>
            <a href="${whatsappLink(storePhone, waMsg)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-sm">
              💬 Avisar pago y coordinar entrega (WhatsApp)
            </a>
          </div>
        </div>`;
    })
    .join('');

  myOrdersBody.querySelectorAll('[data-rate-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openRateDialog(btn.getAttribute('data-rate-id'), btn.getAttribute('data-rate-name'));
    });
  });

  myOrdersBody.querySelectorAll('[data-view-order-receipt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ord = state.customerOrders.find((o) => o.id === btn.getAttribute('data-view-order-receipt'));
      if (ord?.paymentReceipt) {
        openReceiptViewer(ord.paymentReceipt, `Factura / Comprobante — Pedido ${ord.id}`);
      }
    });
  });

  myOrdersBody.querySelectorAll('[data-reupload-receipt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const orderId = btn.getAttribute('data-reupload-receipt');
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = 'image/*,.pdf';
      picker.addEventListener('change', async () => {
        const file = picker.files?.[0];
        if (!file) return;
        try {
          showToast('Subiendo nueva factura/comprobante...');
          const upRes = await fetch('/api/upload-receipt', {
            method: 'POST',
            headers: {
              'X-Customer-Token': state.customerToken,
              'X-File-Name': encodeURIComponent(file.name),
              'Content-Type': file.type || 'application/octet-stream'
            },
            body: file
          });
          const uploaded = await upRes.json();
          if (!upRes.ok) throw new Error(uploaded.error || 'Error al subir archivo');
          await customerApi(`/api/orders/${encodeURIComponent(orderId)}/receipt`, {
            method: 'PATCH',
            body: { paymentReceipt: uploaded }
          });
          showToast('Factura / comprobante actualizado en tu pedido.', 'success');
          await openMyOrdersDialog();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
      picker.click();
    });
  });

  ordersDialog.showModal();
}

function setStarPickerValue(val) {
  state.selectedStars = val;
  starPicker.querySelectorAll('.star-btn').forEach((btn) => {
    const s = Number(btn.getAttribute('data-star'));
    btn.classList.toggle('active', s <= val);
  });
}

starPicker.querySelectorAll('.star-btn').forEach((btn) => {
  btn.addEventListener('click', () => setStarPickerValue(Number(btn.getAttribute('data-star'))));
});

function openRateDialog(productId, productName) {
  const existing = state.ratingsByProduct[productId];
  rateProductId.value = productId;
  rateProductName.textContent = productName;
  rateComment.value = existing?.comment || '';
  setStarPickerValue(existing?.stars || 5);
  rateDialog.showModal();
}

rateForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.customer) return;
  const productId = rateProductId.value;
  try {
    await customerApi(`/api/products/${encodeURIComponent(productId)}/ratings`, {
      method: 'POST',
      body: {
        stars: state.selectedStars,
        comment: rateComment.value.trim()
      }
    });
    rateDialog.close();
    await Promise.all([fetchProducts(), fetchCustomerOrders()]);
    showToast('¡Gracias! Tu calificación fue guardada.', 'success');
    if (ordersDialog.open) {
      openMyOrdersDialog();
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// Events
customerBtn.addEventListener('click', () => openRegisterDialog('login'));
myOrdersBtn.addEventListener('click', openMyOrdersDialog);
cartBtn.addEventListener('click', () => {
  updateCartUI();
  cartDrawer.showModal();
});
searchInput.addEventListener('input', (e) => {
  state.search = e.target.value;
  renderProducts();
});
sortSelect.addEventListener('change', (e) => {
  state.sort = e.target.value;
  renderProducts();
});

// Init
initPasswordToggles();
updateHeaderCustomerUI();
(async () => {
  try {
    await verifyCustomerSession();
    await Promise.all([fetchProducts(), fetchCustomerOrders()]);
  } catch (err) {
    showToast(err.message || 'Error al cargar la tienda.', 'error');
  }
})();

