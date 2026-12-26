import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildInitialCatalog, type CatalogStore } from './server/catalog.ts';
import type { ApiSettings, DispatchLineItem, DispatchRecord, Vendor } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const DISPATCHES_FILE = path.resolve(DATA_DIR, 'dispatches.json');
const SETTINGS_FILE = path.resolve(DATA_DIR, 'settings.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const MAX_DISPATCH_HISTORY = 500;
const MAX_VALIDATION_ERRORS = 50;
const MAX_ITEM_QUANTITY = 1_000_000;
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;

function writeJsonFile<T>(filePath: string, data: T): void {
  ensureDataDir();
  const safeResolved = path.resolve(filePath);
  if (!safeResolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  const tmpFile = path.resolve(
    DATA_DIR,
    `.${path.basename(safeResolved)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );
  try {
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpFile, safeResolved);
  } catch (err) {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }
}

function stripUnsafeControlChars(input: string): string {
  // Strip ASCII control characters and Unicode bidirectional override/isolate controls
  return input.replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '');
}

function safeText(v: unknown, maxLen: number): string {
  if (typeof v !== 'string') return '';
  return stripUnsafeControlChars(v).trim().slice(0, maxLen);
}

function getDefaultSettings(): ApiSettings {
  return {
    mode: 'internal',
    baseUrl: 'https://kardex-api.solico.example/v1',
    basketEndpoint: '/waste-basket/{vendorId}',
    submitEndpoint: '/waste-basket/{vendorId}/submit',
    timeoutMs: 12000,
    defaultOperator: 'اپراتور انبار ضایعات',
  };
}

function isValidRelativeEndpointPath(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 120) return false;
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return false;
  if (trimmed.includes('..') || trimmed.includes('\\') || trimmed.includes('?') || trimmed.includes('#')) {
    return false;
  }
  if (/[\u0000-\u001F\u007F\s]/.test(trimmed)) return false;
  return /^\/[a-zA-Z0-9/_{}.-]+$/.test(trimmed);
}

function isValidExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    const rawHost = parsed.hostname.toLowerCase();
    const host = rawHost.replace(/^\[|\]$/g, '');

    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('127.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.startsWith('0.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
      // Block IPv6 private, link-local, and IPv4-mapped loopback/private forms
      /^(fc|fd|fe[89ab])[0-9a-f:]*$/i.test(host) ||
      /^::ffff:/i.test(host) ||
      // Block non-canonical integer, hex, or octal IPv4 hostnames (e.g., 2130706433, 0x7f000001, 0177.0.0.1)
      /^(0x[0-9a-f]+|\d+)$/i.test(host) ||
      /^(\d+|0x[0-9a-f]+)(\.(\d+|0x[0-9a-f]+)){1,2}$/i.test(host) ||
      /(^|\.)0\d+\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function sanitizeSettingsFromUnknown(raw: unknown, fallback: ApiSettings): ApiSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...fallback };
  }
  const obj = raw as Record<string, unknown>;
  const mode = obj.mode === 'external' ? 'external' : 'internal';
  const baseUrlCandidate = typeof obj.baseUrl === 'string' ? stripUnsafeControlChars(obj.baseUrl).trim().slice(0, 240) : fallback.baseUrl;
  const baseUrl = mode === 'external' && !isValidExternalHttpUrl(baseUrlCandidate) ? fallback.baseUrl : baseUrlCandidate;
  const basketEndpoint = isValidRelativeEndpointPath(obj.basketEndpoint) ? obj.basketEndpoint.trim() : fallback.basketEndpoint;
  const submitEndpoint = isValidRelativeEndpointPath(obj.submitEndpoint) ? obj.submitEndpoint.trim() : fallback.submitEndpoint;
  const timeoutRaw = typeof obj.timeoutMs === 'number' ? obj.timeoutMs : Number(obj.timeoutMs);
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw >= 2000 && timeoutRaw <= 60000 ? Math.round(timeoutRaw) : fallback.timeoutMs;
  const defaultOperator = safeText(obj.defaultOperator, 80) || fallback.defaultOperator;
  return { mode, baseUrl, basketEndpoint, submitEndpoint, timeoutMs, defaultOperator };
}

function parseStrictNonNegativeInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return 0;
  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw) || raw < 0 || raw > MAX_ITEM_QUANTITY) return null;
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '') return 0;
    if (!/^\d{1,7}$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_ITEM_QUANTITY) return null;
    return parsed;
  }
  return null;
}

function sanitizeCsvCell(value: string | number): string {
  const str = stripUnsafeControlChars(String(value));
  const formulaProtected = /^[\s]*[=+\-@\t\r|]/.test(str) ? `'${str}` : str;
  return `"${formulaProtected.replaceAll('"', '""')}"`;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getNextTrackingSeq(records: DispatchRecord[]): number {
  let maxSeq = 0;
  for (const r of records) {
    const match = /-(\d{3,})$/.exec(r.trackingCode);
    if (match) {
      const n = Number(match[1]);
      if (Number.isSafeInteger(n) && n > maxSeq) maxSeq = n;
    }
  }
  return maxSeq + 1;
}

function isSameOriginRequest(req: Request): boolean {
  const originHeader = req.get('origin');
  if (!originHeader) return true;
  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    const forwardedHost = req.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
    const hostHeader = req.get('host')?.trim().toLowerCase();
    const allowedHosts = [forwardedHost, hostHeader].filter(Boolean) as string[];
    if (allowedHosts.length === 0) return true;
    return allowedHosts.includes(originHost);
  } catch {
    return false;
  }
}

interface RateBucket {
  count: number;
  resetAt: number;
}

function createRateLimiter(windowMs: number, maxRequests: number) {
  const buckets = new Map<string, RateBucket>();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    // Periodically clean expired buckets to bound memory usage
    if (buckets.size > 5000) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
      }
    }
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const existing = buckets.get(clientIp);
    if (!existing || existing.resetAt <= now) {
      buckets.set(clientIp, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil((existing.resetAt - now) / 1000)));
      res.status(429).json({ error: 'تعداد درخواست‌ها بیش از حد مجاز است. کمی صبر کنید.' });
      return;
    }
    existing.count += 1;
    next();
  };
}

let catalog: CatalogStore = buildInitialCatalog();
const loadedDispatches = readJsonFile<unknown>(DISPATCHES_FILE, []);
let dispatches: DispatchRecord[] = Array.isArray(loadedDispatches) ? (loadedDispatches as DispatchRecord[]).slice(0, MAX_DISPATCH_HISTORY) : [];
let settings: ApiSettings = sanitizeSettingsFromUnknown(
  readJsonFile<unknown>(SETTINGS_FILE, {}),
  getDefaultSettings(),
);

function enrichVendor(vendorBase: CatalogStore['vendors'][number]): Vendor {
  const items = catalog.itemsByVendor[vendorBase.id] ?? [];
  const totalStockUnits = items.reduce((sum, item) => sum + item.totalStock, 0);
  return {
    ...vendorBase,
    itemCount: items.length,
    totalStockUnits,
  };
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Baseline security headers (kept iframe-compatible for preview environments)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  next();
});

app.use(express.json({ limit: '256kb' }));

const apiReadLimiter = createRateLimiter(60_000, 180);
const apiWriteLimiter = createRateLimiter(60_000, 40);

// Disable caching, enforce rate limits, and check Origin for state-changing API routes
app.use('/api', apiReadLimiter, (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
    if (!isSameOriginRequest(req)) {
      res.status(403).json({ error: 'درخواست از مبدا غیرمجاز رد شد.' });
      return;
    }
    apiWriteLimiter(req, res, next);
    return;
  }
  next();
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.get('/api/vendors', (_req: Request, res: Response) => {
  const list = catalog.vendors.map(enrichVendor);
  res.json({ vendors: list, date: getTodayIso() });
});

app.get('/api/waste-basket/:vendorId', (req: Request, res: Response) => {
  const vendorId = String(req.params.vendorId ?? '').trim();
  if (!ID_PATTERN.test(vendorId)) {
    res.status(400).json({ error: 'شناسه کارخانه مقصد نامعتبر است.' });
    return;
  }
  const vendorBase = catalog.vendors.find((v) => v.id === vendorId);
  if (!vendorBase) {
    res.status(404).json({ error: 'کارخانه مقصد مورد نظر یافت نشد.' });
    return;
  }

  const items = catalog.itemsByVendor[vendorId] ?? [];
  res.json({
    vendor: enrichVendor(vendorBase),
    date: getTodayIso(),
    syncedAt: new Date().toISOString(),
    source: 'internal',
    items,
  });
});

interface SubmitItemBody {
  productCode?: unknown;
  damaged?: unknown;
  undamaged?: unknown;
}

app.post('/api/waste-basket/:vendorId/submit', (req: Request, res: Response) => {
  const vendorId = String(req.params.vendorId ?? '').trim();
  if (!ID_PATTERN.test(vendorId)) {
    res.status(400).json({ error: 'شناسه کارخانه مقصد نامعتبر است.' });
    return;
  }
  const vendorBase = catalog.vendors.find((v) => v.id === vendorId);
  if (!vendorBase) {
    res.status(404).json({ error: 'کارخانه مقصد مورد نظر یافت نشد.' });
    return;
  }

  const rawBody = req.body;
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    res.status(400).json({ error: 'ساختار درخواست ارسالی نامعتبر است.' });
    return;
  }

  const body = rawBody as {
    items?: unknown;
    driverName?: unknown;
    vehiclePlate?: unknown;
    operatorName?: unknown;
    note?: unknown;
  };

  if (!Array.isArray(body.items)) {
    res.status(400).json({ error: 'ساختار لیست اقلام ارسالی نامعتبر است.' });
    return;
  }

  const catalogItems = catalog.itemsByVendor[vendorId] ?? [];
  if (body.items.length > catalogItems.length) {
    res.status(400).json({ error: 'تعداد ردیف‌های ارسالی از سقف اقلام این کارخانه بیشتر است.' });
    return;
  }

  const itemMap = new Map(catalogItems.map((it) => [it.productCode, it]));

  const validationErrors: { productCode: string; name: string; reason: string }[] = [];
  const pushValidationError = (productCode: string, name: string, reason: string) => {
    if (validationErrors.length < MAX_VALIDATION_ERRORS) {
      validationErrors.push({ productCode, name, reason });
    }
  };
  const acceptedLines: DispatchLineItem[] = [];
  const seenCodes = new Set<string>();

  for (const rawEntry of body.items as SubmitItemBody[]) {
    if (!rawEntry || typeof rawEntry !== 'object' || typeof rawEntry.productCode !== 'string') {
      pushValidationError('نامشخص', 'ردیف نامعتبر', 'کد محصول معتبر نیست.');
      continue;
    }

    const code = stripUnsafeControlChars(rawEntry.productCode).trim().slice(0, 64);
    if (!code) {
      pushValidationError('نامشخص', 'ردیف نامعتبر', 'کد محصول معتبر نیست.');
      continue;
    }
    if (seenCodes.has(code)) {
      pushValidationError(code, itemMap.get(code)?.name ?? code, 'کد محصول تکراری در لیست ارسال وجود دارد.');
      continue;
    }
    seenCodes.add(code);

    const catalogItem = itemMap.get(code);
    if (!catalogItem) {
      pushValidationError(code, code, 'محصول در سبد قابل ارسال این کارخانه یافت نشد.');
      continue;
    }

    const damaged = parseStrictNonNegativeInt(rawEntry.damaged);
    const undamaged = parseStrictNonNegativeInt(rawEntry.undamaged);

    if (damaged === null || undamaged === null) {
      pushValidationError(
        code,
        catalogItem.name,
        'تعداد آسیب دیده و آسیب ندیده باید عدد صحیح و نامنفی معتبر باشد.',
      );
      continue;
    }

    const totalSent = damaged + undamaged;
    if (!Number.isSafeInteger(totalSent) || totalSent > MAX_ITEM_QUANTITY) {
      pushValidationError(code, catalogItem.name, 'جمع ارسالی خارج از محدوده مجاز است.');
      continue;
    }
    if (totalSent === 0) {
      continue;
    }

    if (totalSent > catalogItem.totalStock) {
      pushValidationError(
        code,
        catalogItem.name,
        `جمع ارسالی (${totalSent}) از موجودی انبار (${catalogItem.totalStock}) بیشتر است.`,
      );
      continue;
    }

    acceptedLines.push({
      productCode: catalogItem.productCode,
      name: catalogItem.name,
      category: catalogItem.category,
      unit: catalogItem.unit,
      totalStockBefore: catalogItem.totalStock,
      damaged,
      undamaged,
      totalSent,
    });
  }

  if (validationErrors.length > 0) {
    res.status(400).json({
      error: 'برخی اقلام از موجودی کل انبار بیشتر هستند یا مقدار نامعتبر دارند.',
      validationErrors,
    });
    return;
  }

  if (acceptedLines.length === 0) {
    res.status(400).json({
      error: 'حداقل برای یک کالا مقدار آسیب دیده یا آسیب ندیده وارد کنید.',
    });
    return;
  }

  // Apply stock deduction to the in-memory Kardex snapshot
  for (const line of acceptedLines) {
    const target = itemMap.get(line.productCode);
    if (target) {
      target.totalStock = Math.max(0, target.totalStock - line.totalSent);
    }
  }

  const totalDamaged = acceptedLines.reduce((sum, l) => sum + l.damaged, 0);
  const totalUndamaged = acceptedLines.reduce((sum, l) => sum + l.undamaged, 0);
  const totalSent = totalDamaged + totalUndamaged;

  const seq = String(getNextTrackingSeq(dispatches)).padStart(3, '0');
  const dateCompact = getTodayIso().replaceAll('-', '');
  const trackingCode = `SL-${vendorBase.code}-${dateCompact}-${seq}`;
  const id = `dsp-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;

  const record: DispatchRecord = {
    id,
    trackingCode,
    vendorId: vendorBase.id,
    vendorName: vendorBase.name,
    submittedAt: new Date().toISOString(),
    driverName: safeText(body.driverName, 80),
    vehiclePlate: safeText(body.vehiclePlate, 40),
    operatorName: safeText(body.operatorName, 80) || settings.defaultOperator,
    note: safeText(body.note, 300),
    totalCatalogItems: catalogItems.length,
    filledItemCount: acceptedLines.length,
    totalDamaged,
    totalUndamaged,
    totalSent,
    items: acceptedLines,
    apiStatus: 'accepted',
  };

  dispatches = [record, ...dispatches].slice(0, MAX_DISPATCH_HISTORY);
  writeJsonFile(DISPATCHES_FILE, dispatches);

  res.status(201).json({
    dispatch: record,
    updatedVendor: enrichVendor(vendorBase),
  });
});

app.get('/api/dispatches', (_req: Request, res: Response) => {
  res.json({ dispatches });
});

app.get('/api/dispatches/:id', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '').trim();
  if (!ID_PATTERN.test(id)) {
    res.status(400).json({ error: 'شناسه رسید نامعتبر است.' });
    return;
  }
  const record = dispatches.find((d) => d.id === id);
  if (!record) {
    res.status(404).json({ error: 'رسید ارسال مورد نظر یافت نشد.' });
    return;
  }
  res.json({ dispatch: record });
});

app.get('/api/dispatches/:id/csv', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '').trim();
  if (!ID_PATTERN.test(id)) {
    res.status(400).json({ error: 'شناسه رسید نامعتبر است.' });
    return;
  }
  const record = dispatches.find((d) => d.id === id);
  if (!record) {
    res.status(404).json({ error: 'رسید ارسال مورد نظر یافت نشد.' });
    return;
  }

  const header = [
    'شماره پیگیری',
    'کارخانه مقصد',
    'کد محصول',
    'نام محصول',
    'گروه کالایی',
    'واحد',
    'موجودی قبل از ارسال',
    'تعداد آسیب دیده',
    'تعداد آسیب ندیده',
    'جمع ارسالی',
  ];

  const rows = record.items.map((item) => [
    sanitizeCsvCell(record.trackingCode),
    sanitizeCsvCell(record.vendorName),
    sanitizeCsvCell(item.productCode),
    sanitizeCsvCell(item.name),
    sanitizeCsvCell(item.category),
    sanitizeCsvCell(item.unit),
    sanitizeCsvCell(item.totalStockBefore),
    sanitizeCsvCell(item.damaged),
    sanitizeCsvCell(item.undamaged),
    sanitizeCsvCell(item.totalSent),
  ]);

  const csv = '\uFEFF' + [header.map(sanitizeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="solico-dispatch-${record.trackingCode.replace(/[^a-zA-Z0-9_-]/g, '')}.csv"`);
  res.send(csv);
});

app.get('/api/settings', (_req: Request, res: Response) => {
  res.json({ settings });
});

app.post('/api/settings', (req: Request, res: Response) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    res.status(400).json({ error: 'ساختار تنظیمات ارسالی نامعتبر است.' });
    return;
  }
  const body = req.body as Partial<ApiSettings>;
  const mode = body.mode === 'external' ? 'external' : 'internal';
  const baseUrl = typeof body.baseUrl === 'string' ? stripUnsafeControlChars(body.baseUrl).trim().slice(0, 240) : settings.baseUrl;

  if (mode === 'external' && !isValidExternalHttpUrl(baseUrl)) {
    res.status(400).json({
      error: 'آدرس API خارجی باید یک آدرس عمومی معتبر با http یا https باشد.',
    });
    return;
  }

  let basketEndpoint = settings.basketEndpoint;
  if (body.basketEndpoint !== undefined) {
    if (!isValidRelativeEndpointPath(body.basketEndpoint)) {
      res.status(400).json({ error: 'مسیر دریافت سبد نامعتبر است.' });
      return;
    }
    basketEndpoint = body.basketEndpoint.trim();
  }

  let submitEndpoint = settings.submitEndpoint;
  if (body.submitEndpoint !== undefined) {
    if (!isValidRelativeEndpointPath(body.submitEndpoint)) {
      res.status(400).json({ error: 'مسیر ارسال نهایی نامعتبر است.' });
      return;
    }
    submitEndpoint = body.submitEndpoint.trim();
  }

  const timeoutRaw = Number(body.timeoutMs);
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw >= 2000 && timeoutRaw <= 60000 ? Math.round(timeoutRaw) : settings.timeoutMs;
  const defaultOperator = safeText(body.defaultOperator, 80) || settings.defaultOperator;

  settings = { mode, baseUrl, basketEndpoint, submitEndpoint, timeoutMs, defaultOperator };
  writeJsonFile(SETTINGS_FILE, settings);
  res.json({ settings });
});

app.post('/api/catalog/reset', (_req: Request, res: Response) => {
  catalog = buildInitialCatalog();
  res.json({
    ok: true,
    vendors: catalog.vendors.map(enrichVendor),
  });
});

// Return clean JSON error responses for malformed JSON bodies without leaking stack traces
app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, next: NextFunction) => {
  if (err && req.path.startsWith('/api')) {
    if (err.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'قالب JSON درخواست نامعتبر است.' });
      return;
    }
    if (err.type === 'entity.too.large') {
      res.status(413).json({ error: 'حجم درخواست ارسالی بیش از حد مجاز است.' });
      return;
    }
    res.status(err.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
      error: 'خطای داخلی سرور رخ داد.',
    });
    return;
  }
  next(err);
});

async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // Prevent Vite 8's client script from opening failing WebSockets behind reverse proxies when HMR is off
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (!url || !queryToInject) return url;
  return url.includes('?') ? url + '&' + queryToInject : url + '?' + queryToInject;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {
  constructor() { super(); }
  close() { this.remove(); }
}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath, { dotfiles: 'deny', index: 'index.html' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`Solico Waste Kardex server listening on http://localhost:${port}`);
  });
  server.headersTimeout = 30_000;
  server.requestTimeout = 30_000;
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
