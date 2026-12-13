export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatMoney(amount) {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat('es-PE', {
    style: 'currency',
    currency: 'PEN',
    minimumFractionDigits: 2
  }).format(num);
}

export function formatDate(iso) {
  if (!iso) return '';
  const datePart = String(iso).slice(0, 10);
  const [y, m, d] = datePart.split('-');
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

export function renderStars(avg) {
  const rounded = Math.round(Number(avg) || 0);
  let out = '';
  for (let i = 1; i <= 5; i++) {
    out += i <= rounded ? '★' : '☆';
  }
  return out;
}

export function whatsappLink(phone, text = '') {
  const digits = String(phone || '').replace(/\D+/g, '');
  const base = `https://wa.me/${digits}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

export function showToast(message, type = 'info') {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const el = document.createElement('div');
  el.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s';
    setTimeout(() => el.remove(), 220);
  }, 3200);
}

export async function apiRequest(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !(options.body instanceof Blob) && !(options.body instanceof File) && typeof options.body === 'object') {
    headers['Content-Type'] = 'application/json';
    options = { ...options, body: JSON.stringify(options.body) };
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Error ${res.status}`);
  }
  return data;
}

export function enableDialogLightDismiss(dialog) {
  if (!dialog) return;
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) {
      dialog.close();
    }
  });
}

export function initPasswordToggles() {
  document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-toggle-password');
      const input = document.getElementById(targetId);
      if (!input) return;
      const isHidden = input.type === 'password';
      input.type = isHidden ? 'text' : 'password';
      btn.textContent = isHidden ? '🙈' : '👁️';
      btn.setAttribute('aria-label', isHidden ? 'Ocultar contraseña' : 'Ver contraseña');
      btn.setAttribute('title', isHidden ? 'Ocultar contraseña' : 'Ver contraseña');
      btn.setAttribute('aria-pressed', String(isHidden));
    });
  });
}

export function renderMediaPreview(media, alt = 'Producto', compact = false) {
  const m = media || {};
  const url = escapeHtml(m.url || '');
  const fileName = escapeHtml(m.fileName || 'Archivo');
  const kind = m.kind || 'image';

  if (kind === 'image' && url) {
    return `<img src="${url}" alt="${escapeHtml(alt)}" loading="lazy" />`;
  }
  if (kind === 'video' && url) {
    return compact
      ? `<video src="${url}" muted playsinline preload="metadata"></video>`
      : `<video src="${url}" controls playsinline></video>`;
  }
  if (kind === 'audio' && url) {
    return `<div class="file-preview-box">
      <div class="file-preview-icon">🎵</div>
      <div class="file-preview-name">${fileName}</div>
      ${compact ? '' : `<audio src="${url}" controls style="width:90%;margin-top:8px;"></audio>`}
    </div>`;
  }
  if (kind === 'pdf' && url) {
    if (!compact) {
      return `<div class="file-preview-box" style="width:100%;">
        <div class="file-preview-icon">📄</div>
        <div class="file-preview-name">${fileName}</div>
        <a href="${url}" target="_blank" rel="noopener" class="btn btn-primary btn-sm" style="margin-top:6px;">Abrir documento PDF</a>
      </div>`;
    }
    return `<div class="file-preview-box">
      <div class="file-preview-icon">📄</div>
      <div class="file-preview-name">${fileName}</div>
      <span class="ref-tag">Documento PDF</span>
    </div>`;
  }
  return `<div class="file-preview-box">
    <div class="file-preview-icon">📎</div>
    <div class="file-preview-name">${fileName}</div>
    ${compact ? '<span class="ref-tag">Archivo adjunto</span>' : `<a href="${url}" download class="btn btn-primary btn-sm" style="margin-top:6px;">Descargar archivo</a>`}
  </div>`;
}

const THEME_STORAGE_KEY = 'eliu_theme_v1';

export function initThemeToggle() {
  const applyTheme = (theme) => {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.textContent = isDark ? '☀️' : '🌙';
      const label = isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
      btn.setAttribute('title', label);
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    });
  };

  let saved = '';
  try {
    saved = localStorage.getItem(THEME_STORAGE_KEY) || '';
  } catch {
    saved = '';
  }
  const initialTheme = saved === 'dark' || saved === 'light' ? saved : 'light';
  applyTheme(initialTheme);

  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      const next = current === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      applyTheme(next);
    });
  });
}

