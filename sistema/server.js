'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const { generateSalesExcel } = require('./xlsx-export');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const ADMIN_USER = process.env.ADMIN_USER || 'ADMIN';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Alex2026';
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'db.json');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Active session tokens (in-memory)
const adminTokens = new Set();
const customerTokens = new Map(); // token -> customerId

// Simple in-memory rate limiter (brute-force protection)
const rateLimitBuckets = new Map();
const ALLOWED_RECEIPT_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf']);
const UNSAFE_INLINE_EXTS = new Set([
  '.html', '.htm', '.xhtml', '.svg', '.js', '.mjs', '.cjs', '.xml',
  '.css', '.exe', '.bat', '.cmd', '.sh', '.php', '.asp', '.aspx'
]);

function getClientIp(req) {
  return String(req.socket?.remoteAddress || 'unknown');
}

function checkRateLimit(bucketKey, maxRequests, windowMs) {
  const now = Date.now();
  const entry = rateLimitBuckets.get(bucketKey);
  if (!entry || now > entry.resetAt) {
    rateLimitBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    // Occasional cleanup so memory stays bounded
    if (rateLimitBuckets.size > 5000) {
      for (const [k, v] of rateLimitBuckets.entries()) {
        if (now > v.resetAt) rateLimitBuckets.delete(k);
      }
    }
    return true;
  }
  entry.count += 1;
  return entry.count <= maxRequests;
}

function safeEqual(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const hashB = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  );
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.zip': 'application/zip'
};

function todayISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function makeSvgDataUri(title, subtitle, bg1, bg2, emoji) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="440" viewBox="0 0 640 440">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="640" height="440" fill="url(#g)"/>
    <circle cx="540" cy="80" r="110" fill="rgba(255,255,255,0.08)"/>
    <circle cx="100" cy="380" r="130" fill="rgba(255,255,255,0.06)"/>
    <text x="320" y="195" text-anchor="middle" font-size="88" font-family="Segoe UI Emoji, Apple Color Emoji, sans-serif">${emoji}</text>
    <text x="320" y="280" text-anchor="middle" fill="#ffffff" font-size="28" font-weight="700" font-family="system-ui, -apple-system, sans-serif">${title}</text>
    <text x="320" y="318" text-anchor="middle" fill="rgba(255,255,255,0.85)" font-size="16" font-family="system-ui, -apple-system, sans-serif">${subtitle}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function createInitialDb() {
  const now = new Date().toISOString();
  const p1Id = 'prod-auriculares-pro';
  const p2Id = 'prod-reloj-smart';
  const p3Id = 'prod-mochila-urbana';
  const p4Id = 'prod-catalogo-mayorista';

  const c1Id = 'cust-demo-1';
  const c2Id = 'cust-demo-2';

  return {
    products: [
      {
        id: p1Id,
        name: 'Auriculares Inalámbricos Pro',
        category: 'Tecnología',
        price: 129.90,
        cost: 72.00,
        stock: 18,
        referenceCode: 'REF-AUD-2026',
        references: [
          'Modelo: ANC-500 Bluetooth 5.3',
          'Proveedor: AudioTech Latam',
          'Código barras: 7701234567890'
        ],
        description: 'Auriculares con cancelación activa de ruido, batería de 36 horas y estuche de carga rápida USB-C.',
        details: [
          { label: 'Batería', value: 'Hasta 36 horas' },
          { label: 'Conectividad', value: 'Bluetooth 5.3 + USB-C' },
          { label: 'Garantía', value: '12 meses directa' },
          { label: 'Color', value: 'Negro Grafito' }
        ],
        media: {
          url: makeSvgDataUri('Auriculares Pro', 'Cancelación de ruido ANC', '#1e3a8a', '#3b82f6', '🎧'),
          fileName: 'auriculares-pro.svg',
          mimeType: 'image/svg+xml',
          kind: 'image'
        },
        createdAt: now
      },
      {
        id: p2Id,
        name: 'Reloj Inteligente FitPulse',
        category: 'Accesorios',
        price: 185.00,
        cost: 110.00,
        stock: 12,
        referenceCode: 'REF-REL-884',
        references: [
          'Modelo: FitPulse S3 AMOLED',
          'Resistencia: 5 ATM sumergible'
        ],
        description: 'Smartwatch con pantalla AMOLED de alta resolución, monitor cardíaco 24/7, GPS integrado y notificaciones de WhatsApp.',
        details: [
          { label: 'Pantalla', value: '1.43" AMOLED HD' },
          { label: 'Resistencia', value: '5 ATM (natación)' },
          { label: 'Autonomía', value: '10 días de uso típico' }
        ],
        media: {
          url: makeSvgDataUri('Reloj FitPulse', 'AMOLED · GPS · 5 ATM', '#065f46', '#10b981', '⌚'),
          fileName: 'reloj-fitpulse.svg',
          mimeType: 'image/svg+xml',
          kind: 'image'
        },
        createdAt: now
      },
      {
        id: p3Id,
        name: 'Mochila Urbana Impermeable',
        category: 'Moda',
        price: 89.50,
        cost: 46.00,
        stock: 25,
        referenceCode: 'REF-MOC-310',
        references: [
          'Línea: Nomad Urban 22L',
          'Material: Poliéster balístico 900D'
        ],
        description: 'Mochila ejecutiva impermeable con compartimento acolchado para portátil de hasta 16 pulgadas y puerto USB externo.',
        details: [
          { label: 'Capacidad', value: '22 Litros' },
          { label: 'Laptop', value: 'Hasta 16 pulgadas' },
          { label: 'Impermeable', value: 'Sí, cierres sellados' }
        ],
        media: {
          url: makeSvgDataUri('Mochila Urbana', 'Impermeable · Laptop 16"', '#7c2d12', '#ea580c', '🎒'),
          fileName: 'mochila-urbana.svg',
          mimeType: 'image/svg+xml',
          kind: 'image'
        },
        createdAt: now
      },
      {
        id: p4Id,
        name: 'Kit Iluminación Estudio LED',
        category: 'Fotografía',
        price: 149.00,
        cost: 88.00,
        stock: 9,
        referenceCode: 'REF-LED-450',
        references: [
          'Modelo: StudioRing Pro 18"',
          'Incluye trípode metálico 2.1m'
        ],
        description: 'Aro de luz LED regulable de 3200K a 5600K ideal para fotos de catálogo, transmisiones en vivo y creación de contenido.',
        details: [
          { label: 'Diámetro', value: '18 pulgadas (45 cm)' },
          { label: 'Temperatura', value: '3200K - 5600K regulable' },
          { label: 'Trípode', value: 'Aluminio hasta 2.10 m' }
        ],
        media: {
          url: makeSvgDataUri('Kit Estudio LED', 'Regulable · Trípode 2.1m', '#4c1d95', '#8b5cf6', '💡'),
          fileName: 'kit-led.svg',
          mimeType: 'image/svg+xml',
          kind: 'image'
        },
        createdAt: now
      }
    ],
    customers: [
      {
        id: c1Id,
        name: 'María Fernanda López',
        phone: '+57 300 412 8890',
        normalizedPhone: '573004128890',
        createdAt: `${todayISO(-4)}T14:20:00.000Z`
      },
      {
        id: c2Id,
        name: 'Carlos Andrés Gómez',
        phone: '+57 315 890 1122',
        normalizedPhone: '573158901122',
        createdAt: `${todayISO(-2)}T10:05:00.000Z`
      }
    ],
    orders: [
      {
        id: 'ORD-1001',
        customerId: c1Id,
        customerName: 'María Fernanda López',
        customerPhone: '+57 300 412 8890',
        items: [
          { productId: p1Id, name: 'Auriculares Inalámbricos Pro', referenceCode: 'REF-AUD-2026', quantity: 2, unitPrice: 129.90, unitCost: 72.00 },
          { productId: p3Id, name: 'Mochila Urbana Impermeable', referenceCode: 'REF-MOC-310', quantity: 1, unitPrice: 89.50, unitCost: 46.00 }
        ],
        totalRevenue: 349.30,
        totalCost: 190.00,
        grossProfit: 159.30,
        status: 'entregado',
        date: todayISO(-4),
        createdAt: `${todayISO(-4)}T15:10:00.000Z`
      },
      {
        id: 'ORD-1002',
        customerId: c2Id,
        customerName: 'Carlos Andrés Gómez',
        customerPhone: '+57 315 890 1122',
        items: [
          { productId: p2Id, name: 'Reloj Inteligente FitPulse', referenceCode: 'REF-REL-884', quantity: 1, unitPrice: 185.00, unitCost: 110.00 }
        ],
        totalRevenue: 185.00,
        totalCost: 110.00,
        grossProfit: 75.00,
        status: 'entregado',
        date: todayISO(-2),
        createdAt: `${todayISO(-2)}T11:30:00.000Z`
      },
      {
        id: 'ORD-1003',
        customerId: c1Id,
        customerName: 'María Fernanda López',
        customerPhone: '+57 300 412 8890',
        items: [
          { productId: p4Id, name: 'Kit Iluminación Estudio LED', referenceCode: 'REF-LED-450', quantity: 1, unitPrice: 149.00, unitCost: 88.00 }
        ],
        totalRevenue: 149.00,
        totalCost: 88.00,
        grossProfit: 61.00,
        status: 'confirmado',
        date: todayISO(0),
        createdAt: `${todayISO(0)}T09:45:00.000Z`
      }
    ],
    expenses: [
      {
        id: 'EXP-2001',
        date: todayISO(-3),
        type: 'perdida',
        category: 'Mercancía dañada / Merma',
        description: 'Unidad de mochila con defecto de fábrica en cierre',
        amount: 46.00,
        createdAt: `${todayISO(-3)}T17:00:00.000Z`
      },
      {
        id: 'EXP-2002',
        date: todayISO(-1),
        type: 'gasto',
        category: 'Envíos y logística',
        description: 'Guías de mensajería y empaques protectores',
        amount: 32.50,
        createdAt: `${todayISO(-1)}T16:15:00.000Z`
      }
    ],
    ratings: [
      {
        id: 'RAT-3001',
        productId: p1Id,
        customerId: c1Id,
        customerName: 'María Fernanda López',
        stars: 5,
        comment: 'Excelente sonido y la batería dura muchísimo. Llegó muy rápido.',
        createdAt: `${todayISO(-3)}T18:00:00.000Z`
      },
      {
        id: 'RAT-3002',
        productId: p2Id,
        customerId: c2Id,
        customerName: 'Carlos Andrés Gómez',
        stars: 4,
        comment: 'Muy buena pantalla AMOLED y las notificaciones de WhatsApp funcionan perfecto.',
        createdAt: `${todayISO(-1)}T12:20:00.000Z`
      }
    ]
  };
}

function getDefaultPaymentConfig() {
  return {
    holderName: 'Negocios & S.R',
    storeWhatsapp: '+51 987 654 321',
    methods: [
      {
        id: 'yape',
        name: 'Yape',
        badge: '💜 Yape',
        number: '987 654 321',
        instructions: 'Yapea al número indicado y sube la captura o factura de pago.'
      },
      {
        id: 'plin',
        name: 'Plin',
        badge: '🩵 Plin',
        number: '987 654 321',
        instructions: 'Envía el pago por Plin al número indicado y adjunta tu comprobante.'
      },
      {
        id: 'transferencia',
        name: 'Transferencia Bancaria (BCP)',
        badge: '🏦 Transferencia',
        number: '191-98765432-0-15',
        instructions: 'Transfiere a la cuenta en Soles y adjunta tu voucher o factura.'
      },
      {
        id: 'otro',
        name: 'Otro medio de pago',
        badge: '💳 Otro tipo de pago',
        number: '987 654 321',
        instructions: 'Realiza el pago al número indicado y sube tu comprobante.'
      }
    ]
  };
}

function getPaymentConfig(db) {
  if (!db.paymentConfig || !Array.isArray(db.paymentConfig.methods)) {
    db.paymentConfig = getDefaultPaymentConfig();
  } else if (db.paymentConfig.holderName === 'Tienda Eliu') {
    db.paymentConfig.holderName = 'Negocios & S.R';
  }
  return db.paymentConfig;
}

function loadDb() {
  if (!fs.existsSync(DB_PATH)) {
    const initial = createInitialDb();
    saveDb(initial);
    return initial;
  }
  const raw = fs.readFileSync(DB_PATH, 'utf8');
  return JSON.parse(raw);
}

function saveDb(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
}

function normalizePhone(phone) {
  return String(phone || '').replace(/\D+/g, '');
}

function detectMediaKind(mimeType, fileName) {
  const mime = String(mimeType || '').toLowerCase();
  const ext = path.extname(String(fileName || '')).toLowerCase();
  if (mime.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(ext)) {
    return 'image';
  }
  if (mime.startsWith('video/') || ['.mp4', '.webm', '.mov', '.ogg'].includes(ext)) {
    return 'video';
  }
  if (mime.startsWith('audio/') || ['.mp3', '.wav', '.ogg', '.m4a'].includes(ext)) {
    return 'audio';
  }
  if (mime === 'application/pdf' || ext === '.pdf') {
    return 'pdf';
  }
  return 'file';
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 5 * 1024 * 1024) {
        reject(new Error('El cuerpo de la solicitud es demasiado grande.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        if (!text) return resolve({});
        const parsed = JSON.parse(text, (key, value) => {
          if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
            return undefined;
          }
          return value;
        });
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(new Error('Se esperaba un objeto JSON válido.'));
        }
        resolve(parsed);
      } catch {
        reject(new Error('JSON inválido.'));
      }
    });
    req.on('error', reject);
  });
}

function readBinaryBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error(`El archivo supera el límite permitido de ${Math.round(maxBytes / (1024 * 1024))} MB.`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function isAdmin(req) {
  const token = req.headers['x-admin-token'];
  return typeof token === 'string' && adminTokens.has(token);
}

function requireAdmin(req, res) {
  if (!isAdmin(req)) {
    sendJson(res, 401, { error: 'Acceso restringido. Inicia sesión como administrador.' });
    return false;
  }
  return true;
}

function normalizeUsername(username) {
  return String(username || '').trim().toLowerCase();
}

function slugifyNameToUsername(name) {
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

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPassword(password, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function sanitizeCustomer(c) {
  if (!c) return null;
  const { passwordHash, passwordSalt, ...safe } = c;
  return safe;
}

function getAuthenticatedCustomer(req, db) {
  const token = req.headers['x-customer-token'];
  if (typeof token !== 'string' || !customerTokens.has(token)) return null;
  const customerId = customerTokens.get(token);
  return db.customers.find((c) => c.id === customerId) || null;
}

function enrichProducts(db) {
  return db.products.map((p) => {
    const productRatings = db.ratings.filter((r) => r.productId === p.id);
    const ratingCount = productRatings.length;
    const avgRating = ratingCount
      ? Number((productRatings.reduce((acc, r) => acc + r.stars, 0) / ratingCount).toFixed(1))
      : 0;
    return {
      ...p,
      avgRating,
      ratingCount,
      ratings: productRatings.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    };
  });
}

function buildDailyFinanceReport(db, daysParam) {
  const dailyMap = new Map();

  function ensureDay(dateKey) {
    if (!dailyMap.has(dateKey)) {
      dailyMap.set(dateKey, {
        date: dateKey,
        ordersCount: 0,
        revenue: 0,
        productCost: 0,
        grossProfit: 0,
        expensesAndLosses: 0,
        netProfit: 0
      });
    }
    return dailyMap.get(dateKey);
  }

  // If a day window is requested (e.g. 7, 14, 30), seed all days in that range so chart is continuous
  const windowDays = Number(daysParam);
  let minDate = null;
  if (Number.isFinite(windowDays) && windowDays > 0) {
    for (let i = windowDays - 1; i >= 0; i--) {
      const d = todayISO(-i);
      if (!minDate) minDate = d;
      ensureDay(d);
    }
  }

  for (const order of db.orders) {
    if (order.status === 'cancelado') continue;
    const dateKey = order.date || order.createdAt.slice(0, 10);
    if (minDate && dateKey < minDate) continue;
    const entry = ensureDay(dateKey);
    entry.ordersCount += 1;
    entry.revenue += Number(order.totalRevenue) || 0;
    entry.productCost += Number(order.totalCost) || 0;
    entry.grossProfit += Number(order.grossProfit) || 0;
  }

  for (const exp of db.expenses) {
    const dateKey = exp.date || exp.createdAt.slice(0, 10);
    if (minDate && dateKey < minDate) continue;
    const entry = ensureDay(dateKey);
    entry.expensesAndLosses += Number(exp.amount) || 0;
  }

  const days = Array.from(dailyMap.values())
    .map((d) => {
      const revenue = Number(d.revenue.toFixed(2));
      const productCost = Number(d.productCost.toFixed(2));
      const grossProfit = Number((revenue - productCost).toFixed(2));
      const expensesAndLosses = Number(d.expensesAndLosses.toFixed(2));
      const netProfit = Number((grossProfit - expensesAndLosses).toFixed(2));
      return {
        ...d,
        revenue,
        productCost,
        grossProfit,
        expensesAndLosses,
        netProfit
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const totals = days.reduce(
    (acc, d) => {
      acc.ordersCount += d.ordersCount;
      acc.revenue += d.revenue;
      acc.productCost += d.productCost;
      acc.grossProfit += d.grossProfit;
      acc.expensesAndLosses += d.expensesAndLosses;
      acc.netProfit += d.netProfit;
      if (d.netProfit >= 0) acc.totalGains += d.netProfit;
      else acc.totalLosses += Math.abs(d.netProfit);
      return acc;
    },
    {
      ordersCount: 0,
      revenue: 0,
      productCost: 0,
      grossProfit: 0,
      expensesAndLosses: 0,
      netProfit: 0,
      totalGains: 0,
      totalLosses: 0
    }
  );

  for (const key of Object.keys(totals)) {
    if (key !== 'ordersCount') {
      totals[key] = Number(totals[key].toFixed(2));
    }
  }

  return {
    days,
    totals,
    counts: {
      products: db.products.length,
      customers: db.customers.length,
      orders: db.orders.length,
      ratings: db.ratings.length
    }
  };
}

function serveStaticFile(res, filePath, options = {}) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Archivo no encontrado');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const forceDownload = Boolean(options.isUpload && UNSAFE_INLINE_EXTS.has(ext));
  const contentType = forceDownload ? 'application/octet-stream' : (MIME_TYPES[ext] || 'application/octet-stream');
  const stat = fs.statSync(filePath);
  const headers = {
    'Content-Type': contentType,
    'Content-Length': stat.size
  };
  if (forceDownload) {
    headers['Content-Disposition'] = `attachment; filename="${path.basename(filePath).replace(/"/g, '_')}"`;
  }
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

async function requestHandler(req, res) {
  setSecurityHeaders(res);
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;
    const method = req.method;

    // --- API ROUTES ---
    if (pathname.startsWith('/api/')) {
      const db = loadDb();

      // Admin login
      if (pathname === '/api/admin/login' && method === 'POST') {
        const ip = getClientIp(req);
        if (!checkRateLimit(`admin-login:${ip}`, 10, 5 * 60 * 1000)) {
          return sendJson(res, 429, { error: 'Demasiados intentos. Espera unos minutos antes de volver a intentar.' });
        }
        const body = await readJsonBody(req);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        if (!safeEqual(username, ADMIN_USER) || !safeEqual(password, ADMIN_PASSWORD)) {
          return sendJson(res, 401, { error: 'Usuario o contraseña de administrador incorrectos.' });
        }
        const token = crypto.randomBytes(24).toString('hex');
        adminTokens.add(token);
        return sendJson(res, 200, { token, username: ADMIN_USER });
      }

      if (pathname === '/api/admin/session' && method === 'GET') {
        return sendJson(res, 200, { authenticated: isAdmin(req) });
      }

      if (pathname === '/api/admin/logout' && method === 'POST') {
        const token = req.headers['x-admin-token'];
        if (typeof token === 'string') adminTokens.delete(token);
        return sendJson(res, 200, { ok: true });
      }

      // Upload product media (any format: photo, video, pdf, document, etc.)
      if (pathname === '/api/upload' && method === 'POST') {
        if (!requireAdmin(req, res)) return;
        const rawName = decodeURIComponent(String(req.headers['x-file-name'] || 'archivo.bin'));
        const safeBase = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_');
        const ext = path.extname(safeBase).toLowerCase();
        const uniqueName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeBase}`;
        const contentType = String(req.headers['content-type'] || MIME_TYPES[ext] || 'application/octet-stream');

        const buffer = await readBinaryBody(req, MAX_UPLOAD_BYTES);
        if (!buffer.length) {
          return sendJson(res, 400, { error: 'El archivo está vacío.' });
        }
        const targetPath = path.join(UPLOADS_DIR, uniqueName);
        fs.writeFileSync(targetPath, buffer);

        return sendJson(res, 201, {
          url: `/uploads/${uniqueName}`,
          fileName: rawName,
          mimeType: contentType,
          size: buffer.length,
          kind: detectMediaKind(contentType, rawName)
        });
      }

      // Upload payment receipt / invoice (authenticated customer or admin)
      if (pathname === '/api/upload-receipt' && method === 'POST') {
        const ip = getClientIp(req);
        if (!checkRateLimit(`upload-receipt:${ip}`, 20, 10 * 60 * 1000)) {
          return sendJson(res, 429, { error: 'Demasiados comprobantes enviados. Espera unos minutos.' });
        }
        const authCustomer = getAuthenticatedCustomer(req, db);
        if (!authCustomer && !isAdmin(req)) {
          return sendJson(res, 401, { error: 'Inicia sesión para subir tu factura o comprobante de pago.' });
        }
        let rawName = 'comprobante.png';
        try {
          rawName = decodeURIComponent(String(req.headers['x-file-name'] || 'comprobante.png'));
        } catch {
          return sendJson(res, 400, { error: 'Nombre de archivo inválido.' });
        }
        const safeBase = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_');
        const ext = path.extname(safeBase).toLowerCase();
        if (!ALLOWED_RECEIPT_EXTS.has(ext)) {
          return sendJson(res, 400, {
            error: 'Formato no permitido para comprobante. Sube una imagen (PNG, JPG, WEBP, GIF) o PDF.'
          });
        }
        const uniqueName = `receipt-${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeBase}`;
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';

        const buffer = await readBinaryBody(req, MAX_UPLOAD_BYTES);
        if (!buffer.length) {
          return sendJson(res, 400, { error: 'El archivo del comprobante está vacío.' });
        }
        const targetPath = path.join(UPLOADS_DIR, uniqueName);
        fs.writeFileSync(targetPath, buffer);

        return sendJson(res, 201, {
          url: `/uploads/${uniqueName}`,
          fileName: rawName,
          mimeType: contentType,
          size: buffer.length,
          kind: detectMediaKind(contentType, rawName)
        });
      }

      // Get & Update Payment Methods Configuration (Yape, Plin, Transferencia, etc.)
      if (pathname === '/api/payment-config' && method === 'GET') {
        return sendJson(res, 200, { paymentConfig: getPaymentConfig(db) });
      }

      if (pathname === '/api/payment-config' && method === 'PUT') {
        if (!requireAdmin(req, res)) return;
        const body = await readJsonBody(req);
        const current = getPaymentConfig(db);
        const holderName = String(body.holderName ?? current.holderName).trim() || 'Negocios & S.R';
        const storeWhatsapp = String(body.storeWhatsapp ?? current.storeWhatsapp).trim() || '+51 987 654 321';

        const methods = current.methods.map((m) => {
          const incoming = Array.isArray(body.methods)
            ? body.methods.find((x) => x.id === m.id)
            : null;
          return {
            ...m,
            number: incoming && String(incoming.number || '').trim() ? String(incoming.number).trim() : m.number,
            name: incoming && String(incoming.name || '').trim() ? String(incoming.name).trim() : m.name
          };
        });

        db.paymentConfig = { holderName, storeWhatsapp, methods };
        saveDb(db);
        return sendJson(res, 200, { paymentConfig: db.paymentConfig });
      }

      // Products list (public; hides cost unless admin)
      if (pathname === '/api/products' && method === 'GET') {
        const admin = isAdmin(req);
        const enriched = enrichProducts(db).map((p) => {
          if (admin) return p;
          const { cost, ...publicProduct } = p;
          return publicProduct;
        });
        return sendJson(res, 200, { products: enriched });
      }

      // Create product (admin)
      if (pathname === '/api/products' && method === 'POST') {
        if (!requireAdmin(req, res)) return;
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const price = Number(body.price);
        const cost = Number(body.cost ?? 0);
        const stock = Number.isFinite(Number(body.stock)) ? Math.max(0, Math.floor(Number(body.stock))) : 0;

        if (!name) return sendJson(res, 400, { error: 'El nombre del producto es obligatorio.' });
        if (!Number.isFinite(price) || price < 0) return sendJson(res, 400, { error: 'Ingresa un precio de venta válido.' });
        if (!Number.isFinite(cost) || cost < 0) return sendJson(res, 400, { error: 'Ingresa un costo válido.' });

        const mediaInput = body.media && body.media.url ? body.media : null;
        const media = mediaInput
          ? {
            url: String(mediaInput.url).trim(),
            fileName: String(mediaInput.fileName || path.basename(mediaInput.url) || 'archivo'),
            mimeType: String(mediaInput.mimeType || 'application/octet-stream'),
            kind: mediaInput.kind || detectMediaKind(mediaInput.mimeType, mediaInput.fileName || mediaInput.url)
          }
          : {
            url: makeSvgDataUri(name.slice(0, 22), String(body.category || 'Producto'), '#1e293b', '#475569', '📦'),
            fileName: 'producto.svg',
            mimeType: 'image/svg+xml',
            kind: 'image'
          };

        const references = Array.isArray(body.references)
          ? body.references.map((r) => String(r).trim()).filter(Boolean)
          : [];

        const details = Array.isArray(body.details)
          ? body.details
            .map((d) => ({
              label: String(d?.label || '').trim(),
              value: String(d?.value || '').trim()
            }))
            .filter((d) => d.label && d.value)
          : [];

        const product = {
          id: `prod-${crypto.randomBytes(5).toString('hex')}`,
          name,
          category: String(body.category || 'General').trim() || 'General',
          price: Number(price.toFixed(2)),
          cost: Number(cost.toFixed(2)),
          stock,
          referenceCode: String(body.referenceCode || '').trim() || `REF-${Math.floor(1000 + Math.random() * 9000)}`,
          references,
          description: String(body.description || '').trim(),
          details,
          media,
          createdAt: new Date().toISOString()
        };

        db.products.unshift(product);
        saveDb(db);
        return sendJson(res, 201, { product });
      }

      // Product by ID: PUT / DELETE / POST rating
      const productMatch = pathname.match(/^\/api\/products\/([^/]+)(\/ratings)?$/);
      if (productMatch) {
        const productId = decodeURIComponent(productMatch[1]);
        const isRatingsRoute = Boolean(productMatch[2]);

        if (isRatingsRoute && method === 'POST') {
          const authCustomer = getAuthenticatedCustomer(req, db);
          if (!authCustomer) {
            return sendJson(res, 401, { error: 'Debes iniciar sesión con tu cuenta para calificar un producto.' });
          }

          const body = await readJsonBody(req);
          const customerId = authCustomer.id;
          const stars = Number(body.stars);
          const comment = String(body.comment || '').trim();

          const product = db.products.find((p) => p.id === productId);
          if (!product) return sendJson(res, 404, { error: 'Producto no encontrado.' });

          const customer = authCustomer;

          if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
            return sendJson(res, 400, { error: 'La calificación debe ser entre 1 y 5 estrellas.' });
          }

          // Verify customer actually purchased this product (non-cancelled order)
          const hasPurchased = db.orders.some(
            (o) =>
              o.customerId === customerId &&
              o.status !== 'cancelado' &&
              o.items.some((item) => item.productId === productId)
          );
          if (!hasPurchased) {
            return sendJson(res, 403, { error: 'Solo puedes calificar productos que hayas comprado.' });
          }

          const existing = db.ratings.find((r) => r.productId === productId && r.customerId === customerId);
          if (existing) {
            existing.stars = stars;
            existing.comment = comment;
            existing.updatedAt = new Date().toISOString();
          } else {
            db.ratings.push({
              id: `RAT-${crypto.randomBytes(4).toString('hex')}`,
              productId,
              customerId,
              customerName: customer.name,
              stars,
              comment,
              createdAt: new Date().toISOString()
            });
          }

          saveDb(db);
          return sendJson(res, 201, { ok: true });
        }

        if (!isRatingsRoute && method === 'PUT') {
          if (!requireAdmin(req, res)) return;
          const idx = db.products.findIndex((p) => p.id === productId);
          if (idx === -1) return sendJson(res, 404, { error: 'Producto no encontrado.' });

          const body = await readJsonBody(req);
          const current = db.products[idx];
          const name = String(body.name ?? current.name).trim();
          const price = Number(body.price ?? current.price);
          const cost = Number(body.cost ?? current.cost);
          const stock = Number.isFinite(Number(body.stock)) ? Math.max(0, Math.floor(Number(body.stock))) : current.stock;

          if (!name) return sendJson(res, 400, { error: 'El nombre del producto es obligatorio.' });
          if (!Number.isFinite(price) || price < 0) return sendJson(res, 400, { error: 'Precio inválido.' });
          if (!Number.isFinite(cost) || cost < 0) return sendJson(res, 400, { error: 'Costo inválido.' });

          let media = current.media;
          if (body.media && body.media.url) {
            media = {
              url: String(body.media.url).trim(),
              fileName: String(body.media.fileName || path.basename(body.media.url) || 'archivo'),
              mimeType: String(body.media.mimeType || 'application/octet-stream'),
              kind: body.media.kind || detectMediaKind(body.media.mimeType, body.media.fileName || body.media.url)
            };
          }

          db.products[idx] = {
            ...current,
            name,
            category: String(body.category ?? current.category).trim() || 'General',
            price: Number(price.toFixed(2)),
            cost: Number(cost.toFixed(2)),
            stock,
            referenceCode: String(body.referenceCode ?? current.referenceCode).trim() || current.referenceCode,
            references: Array.isArray(body.references)
              ? body.references.map((r) => String(r).trim()).filter(Boolean)
              : current.references,
            description: String(body.description ?? current.description).trim(),
            details: Array.isArray(body.details)
              ? body.details
                .map((d) => ({
                  label: String(d?.label || '').trim(),
                  value: String(d?.value || '').trim()
                }))
                .filter((d) => d.label && d.value)
              : current.details,
            media,
            updatedAt: new Date().toISOString()
          };

          saveDb(db);
          return sendJson(res, 200, { product: db.products[idx] });
        }

        if (!isRatingsRoute && method === 'DELETE') {
          if (!requireAdmin(req, res)) return;
          const idx = db.products.findIndex((p) => p.id === productId);
          if (idx === -1) return sendJson(res, 404, { error: 'Producto no encontrado.' });
          db.products.splice(idx, 1);
          saveDb(db);
          return sendJson(res, 200, { ok: true });
        }
      }

      // Customer registration (Name + Phone/WhatsApp + Username + Password)
      if (pathname === '/api/customers/register' && method === 'POST') {
        const ip = getClientIp(req);
        if (!checkRateLimit(`cust-register:${ip}`, 10, 10 * 60 * 1000)) {
          return sendJson(res, 429, { error: 'Demasiados intentos de registro. Espera unos minutos.' });
        }
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const phone = String(body.phone || '').trim();
        const normalizedPhone = normalizePhone(phone);
        const rawUsername = body.username ? normalizeUsername(body.username) : '';
        const username = rawUsername || slugifyNameToUsername(name);
        const password = String(body.password || '');

        if (name.length < 2) {
          return sendJson(res, 400, { error: 'Por favor ingresa tu nombre y apellidos.' });
        }
        if (normalizedPhone.length < 7) {
          return sendJson(res, 400, { error: 'Por favor ingresa un número de teléfono o WhatsApp válido (mínimo 7 dígitos).' });
        }
        if (!/^[a-z0-9._-]{2,30}$/.test(username)) {
          return sendJson(res, 400, { error: 'Por favor ingresa un nombre y apellidos válidos.' });
        }
        if (password.length < 4) {
          return sendJson(res, 400, { error: 'La contraseña debe tener al menos 4 caracteres.' });
        }

        const existingByUser = db.customers.find(
          (c) => normalizeUsername(c.username) === username || slugifyNameToUsername(c.name) === username
        );
        if (existingByUser || username === normalizeUsername(ADMIN_USER)) {
          return sendJson(res, 409, { error: 'Ya existe una cuenta registrada con ese nombre. Si ya tienes cuenta, inicia sesión.' });
        }

        const { salt, hash } = hashPassword(password);
        const customer = {
          id: `cust-${crypto.randomBytes(5).toString('hex')}`,
          username,
          name,
          phone,
          normalizedPhone,
          passwordSalt: salt,
          passwordHash: hash,
          createdAt: new Date().toISOString()
        };
        db.customers.unshift(customer);
        saveDb(db);

        const token = crypto.randomBytes(24).toString('hex');
        customerTokens.set(token, customer.id);
        return sendJson(res, 201, { customer: sanitizeCustomer(customer), token });
      }

      // Unified login (Admin OR Customer via Username + Password)
      if (pathname === '/api/customers/login' && method === 'POST') {
        const ip = getClientIp(req);
        if (!checkRateLimit(`cust-login:${ip}`, 15, 5 * 60 * 1000)) {
          return sendJson(res, 429, { error: 'Demasiados intentos. Espera unos minutos antes de volver a intentar.' });
        }
        const body = await readJsonBody(req);
        const rawIdentifier = String(body.username || '').trim();
        const username = normalizeUsername(rawIdentifier);
        const slugIdentifier = slugifyNameToUsername(rawIdentifier);
        const password = String(body.password || '');

        // Check if credentials match Admin (timing-safe)
        if (safeEqual(username, normalizeUsername(ADMIN_USER)) && safeEqual(password, ADMIN_PASSWORD)) {
          const token = crypto.randomBytes(24).toString('hex');
          adminTokens.add(token);
          return sendJson(res, 200, { role: 'admin', token, username: ADMIN_USER });
        }

        const customer = db.customers.find(
          (c) =>
            normalizeUsername(c.username) === username ||
            normalizeUsername(c.username) === slugIdentifier ||
            normalizeUsername(c.name) === username ||
            slugifyNameToUsername(c.name) === slugIdentifier
        );
        if (!customer || !verifyPassword(password, customer.passwordSalt, customer.passwordHash)) {
          return sendJson(res, 401, { error: 'Usuario o contraseña incorrectos.' });
        }

        const token = crypto.randomBytes(24).toString('hex');
        customerTokens.set(token, customer.id);
        return sendJson(res, 200, { role: 'customer', customer: sanitizeCustomer(customer), token });
      }

      // Customer session check
      if (pathname === '/api/customers/session' && method === 'GET') {
        const customer = getAuthenticatedCustomer(req, db);
        return sendJson(res, 200, {
          authenticated: Boolean(customer),
          customer: sanitizeCustomer(customer)
        });
      }

      // Customer logout
      if (pathname === '/api/customers/logout' && method === 'POST') {
        const token = req.headers['x-customer-token'];
        if (typeof token === 'string') customerTokens.delete(token);
        return sendJson(res, 200, { ok: true });
      }

      // Customer orders & purchased product IDs (private to authenticated customer)
      const custOrdersMatch = pathname.match(/^\/api\/customers\/([^/]+)\/orders$/);
      if (custOrdersMatch && method === 'GET') {
        const customerId = decodeURIComponent(custOrdersMatch[1]);
        const authCustomer = getAuthenticatedCustomer(req, db);
        if (!authCustomer || authCustomer.id !== customerId) {
          return sendJson(res, 401, { error: 'Inicia sesión para consultar tus compras.' });
        }

        const orders = db.orders
          .filter((o) => o.customerId === customerId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        const ratingsByProduct = {};
        for (const r of db.ratings) {
          if (r.customerId === customerId) {
            ratingsByProduct[r.productId] = r;
          }
        }

        const purchasedProductIds = Array.from(
          new Set(
            orders
              .filter((o) => o.status !== 'cancelado')
              .flatMap((o) => o.items.map((i) => i.productId))
          )
        );

        return sendJson(res, 200, { customer: sanitizeCustomer(authCustomer), orders, purchasedProductIds, ratingsByProduct });
      }

      // Admin list customers
      if (pathname === '/api/customers' && method === 'GET') {
        if (!requireAdmin(req, res)) return;
        const customers = db.customers.map((c) => {
          const custOrders = db.orders.filter((o) => o.customerId === c.id && o.status !== 'cancelado');
          const totalSpent = Number(custOrders.reduce((s, o) => s + o.totalRevenue, 0).toFixed(2));
          return {
            ...sanitizeCustomer(c),
            ordersCount: custOrders.length,
            totalSpent
          };
        });
        return sendJson(res, 200, { customers });
      }

      // Admin delete customer
      const custMatch = pathname.match(/^\/api\/customers\/([^/]+)$/);
      if (custMatch && method === 'DELETE') {
        if (!requireAdmin(req, res)) return;
        const customerId = decodeURIComponent(custMatch[1]);
        const idx = db.customers.findIndex((c) => c.id === customerId);
        if (idx === -1) return sendJson(res, 404, { error: 'Cliente no encontrado.' });
        db.customers.splice(idx, 1);
        for (const [token, cid] of customerTokens.entries()) {
          if (cid === customerId) customerTokens.delete(token);
        }
        saveDb(db);
        return sendJson(res, 200, { ok: true });
      }

      // Create order (checkout from cart)
      if (pathname === '/api/orders' && method === 'POST') {
        const authCustomer = getAuthenticatedCustomer(req, db);
        if (!authCustomer) {
          return sendJson(res, 401, { error: 'Debes iniciar sesión con tu cuenta antes de comprar.' });
        }
        const body = await readJsonBody(req);
        const itemsInput = Array.isArray(body.items) ? body.items : [];
        const customer = authCustomer;
        if (!itemsInput.length) {
          return sendJson(res, 400, { error: 'El carrito está vacío.' });
        }

        const resolvedItems = [];
        let totalRevenue = 0;
        let totalCost = 0;

        for (const rawItem of itemsInput) {
          const product = db.products.find((p) => p.id === rawItem.productId);
          const qty = Math.floor(Number(rawItem.quantity));
          if (!product) {
            return sendJson(res, 400, { error: 'Uno de los productos del carrito ya no existe.' });
          }
          if (!Number.isFinite(qty) || qty < 1) {
            return sendJson(res, 400, { error: `Cantidad inválida para ${product.name}.` });
          }
          if (product.stock < qty) {
            return sendJson(res, 400, {
              error: `Stock insuficiente para "${product.name}". Disponible: ${product.stock}.`
            });
          }
          resolvedItems.push({
            productId: product.id,
            name: product.name,
            referenceCode: product.referenceCode,
            quantity: qty,
            unitPrice: product.price,
            unitCost: product.cost
          });
          totalRevenue += product.price * qty;
          totalCost += product.cost * qty;
        }

        // Deduct stock
        for (const item of resolvedItems) {
          const product = db.products.find((p) => p.id === item.productId);
          product.stock -= item.quantity;
        }

        const payConfig = getPaymentConfig(db);
        const methodId = String(body.paymentMethodId || 'yape').toLowerCase();
        const selectedMethod = payConfig.methods.find((m) => m.id === methodId) || payConfig.methods[0];
        const paymentReference = String(body.paymentReference || '').trim();
        const receiptInput = body.paymentReceipt && body.paymentReceipt.url ? body.paymentReceipt : null;
        const paymentReceipt = receiptInput
          ? {
            url: String(receiptInput.url).trim(),
            fileName: String(receiptInput.fileName || 'comprobante'),
            mimeType: String(receiptInput.mimeType || 'image/png'),
            kind: receiptInput.kind || detectMediaKind(receiptInput.mimeType, receiptInput.fileName || receiptInput.url),
            uploadedAt: new Date().toISOString()
          }
          : null;

        const order = {
          id: `ORD-${Math.floor(1000 + Math.random() * 9000)}`,
          customerId: customer.id,
          customerName: customer.name,
          customerPhone: customer.phone,
          items: resolvedItems,
          totalRevenue: Number(totalRevenue.toFixed(2)),
          totalCost: Number(totalCost.toFixed(2)),
          grossProfit: Number((totalRevenue - totalCost).toFixed(2)),
          paymentMethodId: selectedMethod.id,
          paymentMethodName: selectedMethod.name,
          paymentNumber: selectedMethod.number,
          paymentHolder: payConfig.holderName,
          paymentReference,
          paymentReceipt,
          status: 'pendiente',
          date: todayISO(0),
          createdAt: new Date().toISOString()
        };

        db.orders.unshift(order);
        saveDb(db);
        return sendJson(res, 201, { order });
      }

      // Customer attach/update payment receipt on an existing order
      const orderReceiptMatch = pathname.match(/^\/api\/orders\/([^/]+)\/receipt$/);
      if (orderReceiptMatch && method === 'PATCH') {
        const authCustomer = getAuthenticatedCustomer(req, db);
        if (!authCustomer) {
          return sendJson(res, 401, { error: 'Inicia sesión para adjuntar tu factura o comprobante de pago.' });
        }
        const orderId = decodeURIComponent(orderReceiptMatch[1]);
        const order = db.orders.find((o) => o.id === orderId && o.customerId === authCustomer.id);
        if (!order) return sendJson(res, 404, { error: 'Pedido no encontrado.' });

        const body = await readJsonBody(req);
        if (body.paymentReceipt && body.paymentReceipt.url) {
          order.paymentReceipt = {
            url: String(body.paymentReceipt.url).trim(),
            fileName: String(body.paymentReceipt.fileName || 'comprobante'),
            mimeType: String(body.paymentReceipt.mimeType || 'image/png'),
            kind: body.paymentReceipt.kind || detectMediaKind(body.paymentReceipt.mimeType, body.paymentReceipt.fileName || body.paymentReceipt.url),
            uploadedAt: new Date().toISOString()
          };
        }
        if (body.paymentReference !== undefined) {
          order.paymentReference = String(body.paymentReference || '').trim();
        }
        order.updatedAt = new Date().toISOString();
        saveDb(db);
        return sendJson(res, 200, { order });
      }

      // Admin list orders
      if (pathname === '/api/orders' && method === 'GET') {
        if (!requireAdmin(req, res)) return;
        const orders = [...db.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return sendJson(res, 200, { orders });
      }

      // Admin update order status
      const orderStatusMatch = pathname.match(/^\/api\/orders\/([^/]+)\/status$/);
      if (orderStatusMatch && method === 'PATCH') {
        if (!requireAdmin(req, res)) return;
        const orderId = decodeURIComponent(orderStatusMatch[1]);
        const order = db.orders.find((o) => o.id === orderId);
        if (!order) return sendJson(res, 404, { error: 'Pedido no encontrado.' });

        const body = await readJsonBody(req);
        const nextStatus = String(body.status || '').toLowerCase();
        const allowed = ['pendiente', 'confirmado', 'entregado', 'cancelado'];
        if (!allowed.includes(nextStatus)) {
          return sendJson(res, 400, { error: 'Estado no válido.' });
        }

        // Restock or deduct stock if transitioning to/from cancelado
        if (order.status !== 'cancelado' && nextStatus === 'cancelado') {
          for (const item of order.items) {
            const p = db.products.find((prod) => prod.id === item.productId);
            if (p) p.stock += item.quantity;
          }
        } else if (order.status === 'cancelado' && nextStatus !== 'cancelado') {
          for (const item of order.items) {
            const p = db.products.find((prod) => prod.id === item.productId);
            if (p) p.stock = Math.max(0, p.stock - item.quantity);
          }
        }

        order.status = nextStatus;
        order.updatedAt = new Date().toISOString();
        saveDb(db);
        return sendJson(res, 200, { order });
      }

      // Admin expenses & losses
      if (pathname === '/api/expenses' && method === 'GET') {
        if (!requireAdmin(req, res)) return;
        const expenses = [...db.expenses].sort((a, b) => b.date.localeCompare(a.date));
        return sendJson(res, 200, { expenses });
      }

      if (pathname === '/api/expenses' && method === 'POST') {
        if (!requireAdmin(req, res)) return;
        const body = await readJsonBody(req);
        const amount = Number(body.amount);
        const date = String(body.date || todayISO(0)).slice(0, 10);
        const type = body.type === 'perdida' ? 'perdida' : 'gasto';
        const category = String(body.category || 'Otros').trim() || 'Otros';
        const description = String(body.description || '').trim();

        if (!Number.isFinite(amount) || amount <= 0) {
          return sendJson(res, 400, { error: 'El monto debe ser mayor a 0.' });
        }

        const expense = {
          id: `EXP-${crypto.randomBytes(4).toString('hex')}`,
          date,
          type,
          category,
          description,
          amount: Number(amount.toFixed(2)),
          createdAt: new Date().toISOString()
        };

        db.expenses.unshift(expense);
        saveDb(db);
        return sendJson(res, 201, { expense });
      }

      const expMatch = pathname.match(/^\/api\/expenses\/([^/]+)$/);
      if (expMatch && method === 'DELETE') {
        if (!requireAdmin(req, res)) return;
        const expId = decodeURIComponent(expMatch[1]);
        const idx = db.expenses.findIndex((e) => e.id === expId);
        if (idx === -1) return sendJson(res, 404, { error: 'Registro no encontrado.' });
        db.expenses.splice(idx, 1);
        saveDb(db);
        return sendJson(res, 200, { ok: true });
      }

      // Admin daily profit/loss analytics
      if (pathname === '/api/analytics/daily' && method === 'GET') {
        if (!requireAdmin(req, res)) return;
        const daysParam = parsedUrl.searchParams.get('days');
        const report = buildDailyFinanceReport(db, daysParam);
        return sendJson(res, 200, report);
      }

      // Admin export all sales data as Excel (.xlsx)
      if (pathname === '/api/export/excel' && method === 'GET') {
        if (!requireAdmin(req, res)) return;
        const daysParam = parsedUrl.searchParams.get('days') || '0';
        const analytics = buildDailyFinanceReport(db, daysParam);
        const xlsxBuffer = generateSalesExcel(db, analytics);
        const fileName = `reporte-ventas-${todayISO(0)}.xlsx`;
        res.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${fileName}"`,
          'Content-Length': xlsxBuffer.length,
          'Cache-Control': 'no-store'
        });
        res.end(xlsxBuffer);
        return;
      }

      return sendJson(res, 404, { error: 'Ruta API no encontrada.' });
    }

    // --- UPLOADED FILES ---
    if (pathname.startsWith('/uploads/')) {
      let decodedName = '';
      try {
        decodedName = decodeURIComponent(pathname.slice('/uploads/'.length));
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Ruta inválida');
        return;
      }
      const safeName = path.basename(decodedName);
      const resolvedUploadsDir = path.resolve(UPLOADS_DIR);
      const filePath = path.resolve(resolvedUploadsDir, safeName);
      if (!filePath.startsWith(resolvedUploadsDir + path.sep)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Acceso denegado');
        return;
      }
      return serveStaticFile(res, filePath, { isUpload: true });
    }

    // --- STATIC PAGES ---
    if (pathname === '/' || pathname === '/index.html') {
      return serveStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
    }
    if (pathname === '/admin' || pathname === '/admin.html') {
      return serveStaticFile(res, path.join(PUBLIC_DIR, 'admin.html'));
    }

    let decodedStatic = '';
    try {
      decodedStatic = decodeURIComponent(pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Ruta inválida');
      return;
    }
    const resolvedPublicDir = path.resolve(PUBLIC_DIR);
    const staticPath = path.resolve(resolvedPublicDir, `.${decodedStatic}`);
    if (staticPath.startsWith(resolvedPublicDir + path.sep)) {
      return serveStaticFile(res, staticPath);
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('No encontrado');
  } catch (err) {
    console.error('[Server Error]', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err.message || 'Error interno del servidor.' });
    }
  }
}

const server = http.createServer(requestHandler);

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`Sistema de Ventas corriendo en http://${HOST}:${PORT}`);
    console.log(`  -> Tienda: http://${HOST}:${PORT}/`);
    console.log(`  -> Panel Admin: http://${HOST}:${PORT}/admin (usuario: ${ADMIN_USER})`);
  });
}

module.exports = { server, requestHandler };
