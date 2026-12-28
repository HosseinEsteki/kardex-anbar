import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildInitialCatalog, type CatalogStore } from './server/catalog.ts';
import {
  SESSION_TTL_MS,
  USERNAME_PATTERN,
  createSessionToken,
  getEnvAdminConfig,
  hashPassword,
  normalizeUsername,
  parseStrictUserRole,
  sanitizeStoredUsers,
  timingSafeStringEqual,
  toManagedUser,
  toPublicAuthUser,
  verifyPassword,
  type SessionEntry,
  type StoredUserRecord,
} from './server/auth.ts';
import type {
  ApiSettings,
  AuthUser,
  DataBatch,
  DispatchLineItem,
  DispatchRecord,
  ImportMode,
  OperatorSummary,
  UserRole,
  Vendor,
  WasteItem,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const DISPATCHES_FILE = path.resolve(DATA_DIR, 'dispatches.json');
const SETTINGS_FILE = path.resolve(DATA_DIR, 'settings.json');
const USERS_FILE = path.resolve(DATA_DIR, 'users.json');
const CATALOG_FILE = path.resolve(DATA_DIR, 'catalog.json');
const BATCHES_FILE = path.resolve(DATA_DIR, 'batches.json');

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
const MAX_BATCH_HISTORY = 200;
const MAX_IMPORT_ITEMS = 2500;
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

function isValidCatalogStore(value: unknown): value is CatalogStore {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return (
    Array.isArray(obj.vendors) &&
    obj.vendors.length > 0 &&
    Boolean(obj.itemsByVendor) &&
    typeof obj.itemsByVendor === 'object' &&
    !Array.isArray(obj.itemsByVendor)
  );
}

function getNextBatchSeq(records: DataBatch[]): number {
  let maxSeq = 0;
  for (const r of records) {
    const match = /-(\d{3,})$/.exec(r.batchCode);
    if (match) {
      const n = Number(match[1]);
      if (Number.isSafeInteger(n) && n > maxSeq) maxSeq = n;
    }
  }
  return maxSeq + 1;
}

function sanitizeVendorId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || `vendor-${Date.now()}`;
}

function sanitizeImportedItems(
  rawItems: unknown,
  vendorId: string,
  vendorName: string,
): { items: WasteItem[]; error?: string } {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { items: [], error: 'حداقل یک ردیف کالای معتبر در فایل اکسل لازم است.' };
  }
  if (rawItems.length > MAX_IMPORT_ITEMS) {
    return { items: [], error: `حداکثر ${MAX_IMPORT_ITEMS} ردیف در هر فایل اکسل مجاز است.` };
  }

  const seen = new Set<string>();
  const cleaned: WasteItem[] = [];

  for (let i = 0; i < rawItems.length; i++) {
    const row = rawItems[i];
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      return { items: [], error: `ردیف ${i + 1} ساختار معتبر ندارد.` };
    }
    const obj = row as Record<string, unknown>;
    const productCode = safeText(obj.productCode, 64);
    const name = safeText(obj.name, 160);
    if (!productCode || !name) {
      return { items: [], error: `ردیف ${i + 1} فاقد کد کالا یا نام کالا است.` };
    }
    if (seen.has(productCode)) {
      return { items: [], error: `کد کالای تکراری «${productCode}» در ردیف ${i + 1} وجود دارد.` };
    }
    seen.add(productCode);

    const totalStock = parseStrictNonNegativeInt(obj.totalStock);
    if (totalStock === null) {
      return { items: [], error: `موجودی کل برای کد کالا «${productCode}» باید عدد صحیح نامنفی باشد.` };
    }

    cleaned.push({
      productCode,
      barcode: safeText(obj.barcode, 64) || productCode,
      name,
      category: safeText(obj.category, 80) || 'عمومی',
      brand: safeText(obj.brand, 80) || 'سولیکو',
      unit: safeText(obj.unit, 32) || 'عدد',
      totalStock,
      vendorId,
      vendorName,
      shelfZone: safeText(obj.shelfZone, 80) || 'نامشخص',
    });
  }

  return { items: cleaned };
}

function ensureVendorExists(vendorId: string, newVendorName?: string): CatalogStore['vendors'][number] | null {
  const existing = catalog.vendors.find((v) => v.id === vendorId);
  if (existing) return existing;
  const trimmedName = safeText(newVendorName, 120);
  if (!trimmedName) return null;
  const shortName = trimmedName.slice(0, 40);
  const code = `VND-${String(catalog.vendors.length + 1).padStart(2, '0')}`;
  const created: CatalogStore['vendors'][number] = {
    id: vendorId,
    name: trimmedName,
    shortName,
    city: 'سفارشی',
    division: 'واردشده با اکسل',
    code,
  };
  catalog.vendors = [...catalog.vendors, created];
  catalog.itemsByVendor[vendorId] = [];
  return created;
}

function applyCatalogImport(vendorId: string, incomingItems: WasteItem[], mode: ImportMode): WasteItem[] {
  const current = catalog.itemsByVendor[vendorId] ?? [];
  let nextItems: WasteItem[];
  if (mode === 'replace') {
    nextItems = incomingItems;
  } else {
    const map = new Map<string, WasteItem>();
    for (const item of current) map.set(item.productCode, item);
    for (const item of incomingItems) map.set(item.productCode, item);
    nextItems = Array.from(map.values());
  }
  catalog.itemsByVendor[vendorId] = nextItems;
  writeJsonFile(CATALOG_FILE, catalog);
  return nextItems;
}

function isKardexOrAbove(role: UserRole | undefined): boolean {
  return role === 'kardex_officer' || role === 'super_admin';
}

function canAccessBatch(user: AuthUser, batch: DataBatch): boolean {
  if (isKardexOrAbove(user.role)) return true;
  return batch.assignedToUserId === null || batch.assignedToUserId === user.id;
}

const loadedCatalog = readJsonFile<unknown>(CATALOG_FILE, null);
let catalog: CatalogStore = isValidCatalogStore(loadedCatalog) ? loadedCatalog : buildInitialCatalog();
const loadedBatches = readJsonFile<unknown>(BATCHES_FILE, []);
let batches: DataBatch[] = Array.isArray(loadedBatches) ? (loadedBatches as DataBatch[]).slice(0, MAX_BATCH_HISTORY) : [];
const loadedDispatches = readJsonFile<unknown>(DISPATCHES_FILE, []);
let dispatches: DispatchRecord[] = Array.isArray(loadedDispatches) ? (loadedDispatches as DispatchRecord[]).slice(0, MAX_DISPATCH_HISTORY) : [];
let settings: ApiSettings = sanitizeSettingsFromUnknown(
  readJsonFile<unknown>(SETTINGS_FILE, {}),
  getDefaultSettings(),
);
const loadedUsersResult = sanitizeStoredUsers(readJsonFile<unknown>(USERS_FILE, []));
let users: StoredUserRecord[] = loadedUsersResult.users;
if (loadedUsersResult.migrated) {
  writeJsonFile(USERS_FILE, users);
}
const sessions = new Map<string, SessionEntry>();

interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
  authToken?: string;
}

function hasActiveSuperAdminAccount(): boolean {
  return users.some((u) => u.role === 'super_admin' && u.active);
}

function needsAdminBootstrap(): boolean {
  return !getEnvAdminConfig().configured && !hasActiveSuperAdminAccount();
}

function cleanupExpiredSessions(): void {
  const now = Date.now();
  for (const [token, entry] of sessions) {
    if (entry.expiresAt <= now) sessions.delete(token);
  }
}

function issueSession(user: AuthUser): string {
  cleanupExpiredSessions();
  const token = createSessionToken();
  sessions.set(token, {
    token,
    user,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

function revokeUserSessions(userId: string): void {
  for (const [token, entry] of sessions) {
    if (entry.user.id === userId) sessions.delete(token);
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = /^Bearer\s+([a-f0-9]{32,128})$/i.exec(header.trim());
  return match ? match[1] : null;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  cleanupExpiredSessions();
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'برای ادامه، لطفاً وارد حساب کاربری خود شوید.' });
    return;
  }
  const session = sessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    if (session) sessions.delete(token);
    res.status(401).json({ error: 'نشست کاربری منقضی شده است. لطفاً دوباره وارد شوید.' });
    return;
  }

  // Verify non-env users are still active
  if (!session.user.isEnvAdmin) {
    const dbUser = users.find((u) => u.id === session.user.id);
    if (!dbUser || !dbUser.active) {
      sessions.delete(token);
      res.status(401).json({ error: 'حساب کاربری غیرفعال یا حذف شده است.' });
      return;
    }
    session.user = toPublicAuthUser(dbUser);
  }

  req.authUser = session.user;
  req.authToken = token;
  next();
}

function requireSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.authUser?.role !== 'super_admin') {
      res.status(403).json({ error: 'این عملیات فقط توسط سوپر ادمین مجاز است.' });
      return;
    }
    next();
  });
}

function requireKardexOrAbove(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (!isKardexOrAbove(req.authUser?.role)) {
      res.status(403).json({ error: 'این عملیات فقط برای مسئول کاردکس یا سوپر ادمین مجاز است.' });
      return;
    }
    next();
  });
}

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

const largeJsonPaths = new Set(['/api/batches', '/api/catalog/import']);
const defaultJsonParser = express.json({ limit: '256kb' });
const importJsonParser = express.json({ limit: '3mb' });
app.use((req, res, next) => {
  if (req.method === 'POST' && largeJsonPaths.has(req.path)) {
    importJsonParser(req, res, next);
    return;
  }
  defaultJsonParser(req, res, next);
});

const apiReadLimiter = createRateLimiter(60_000, 180);
const apiWriteLimiter = createRateLimiter(60_000, 40);
const authLimiter = createRateLimiter(60_000, 15);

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

// ---------------- Auth Endpoints ----------------
app.get('/api/auth/status', (_req: Request, res: Response) => {
  res.json({
    needsBootstrap: needsAdminBootstrap(),
    envAdminConfigured: getEnvAdminConfig().configured,
  });
});

app.post('/api/auth/bootstrap', authLimiter, (req: Request, res: Response) => {
  if (!needsAdminBootstrap()) {
    res.status(409).json({ error: 'حساب مدیر سیستم قبلاً ایجاد شده است. لطفاً از صفحه ورود استفاده کنید.' });
    return;
  }

  const body = (req.body ?? {}) as { username?: unknown; displayName?: unknown; password?: unknown };
  const username = normalizeUsername(body.username);
  const displayName = safeText(body.displayName, 80);
  const password = typeof body.password === 'string' ? body.password : '';

  if (!USERNAME_PATTERN.test(username)) {
    res.status(400).json({ error: 'نام کاربری باید بین ۳ تا ۴۰ کاراکتر انگلیسی، عدد یا . _ - باشد.' });
    return;
  }
  if (displayName.length < 2) {
    res.status(400).json({ error: 'نام و نام خانوادگی مدیر را وارد کنید.' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'رمز عبور باید حداقل ۸ کاراکتر باشد.' });
    return;
  }

  const { salt, hash } = hashPassword(password);
  const adminUser: StoredUserRecord = {
    id: `usr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    username,
    displayName,
    role: 'super_admin',
    active: true,
    passwordSalt: salt,
    passwordHash: hash,
    createdAt: new Date().toISOString(),
  };

  users = [adminUser, ...users];
  writeJsonFile(USERS_FILE, users);

  const publicUser = toPublicAuthUser(adminUser);
  const token = issueSession(publicUser);
  res.status(201).json({ token, user: publicUser });
});

app.post('/api/auth/login', authLimiter, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { username?: unknown; password?: unknown };
  const username = normalizeUsername(body.username);
  const password = typeof body.password === 'string' ? body.password : '';

  if (!username || !password) {
    res.status(400).json({ error: 'نام کاربری و رمز عبور را وارد کنید.' });
    return;
  }

  // Check env-configured admin override first
  const envAdmin = getEnvAdminConfig();
  if (
    envAdmin.configured &&
    timingSafeStringEqual(username, envAdmin.username) &&
    timingSafeStringEqual(password, envAdmin.passcode)
  ) {
    const publicUser: AuthUser = {
      id: 'env-admin',
      username: envAdmin.username,
      displayName: 'سوپر ادمین',
      role: 'super_admin',
      isEnvAdmin: true,
    };
    const token = issueSession(publicUser);
    res.json({ token, user: publicUser });
    return;
  }

  const record = users.find((u) => u.username === username);
  if (!record || !record.active) {
    res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
    return;
  }

  if (!verifyPassword(password, record.passwordSalt, record.passwordHash)) {
    res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
    return;
  }

  const publicUser = toPublicAuthUser(record);
  const token = issueSession(publicUser);
  res.json({ token, user: publicUser });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.authUser });
});

app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.authToken) sessions.delete(req.authToken);
  res.json({ ok: true });
});

// ---------------- Super Admin User Management ----------------
app.get('/api/users', requireSuperAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ users: users.map(toManagedUser) });
});

app.post('/api/users', requireSuperAdmin, (req: AuthenticatedRequest, res: Response) => {
  const body = (req.body ?? {}) as {
    username?: unknown;
    displayName?: unknown;
    password?: unknown;
    role?: unknown;
  };
  const username = normalizeUsername(body.username);
  const displayName = safeText(body.displayName, 80);
  const password = typeof body.password === 'string' ? body.password : '';
  const parsedRole = parseStrictUserRole(body.role);

  if (!parsedRole) {
    res.status(400).json({ error: 'سطح دسترسی انتخاب‌شده معتبر نیست.' });
    return;
  }
  if (!USERNAME_PATTERN.test(username)) {
    res.status(400).json({ error: 'نام کاربری باید بین ۳ تا ۴۰ کاراکتر انگلیسی، عدد یا . _ - باشد.' });
    return;
  }
  if (displayName.length < 2) {
    res.status(400).json({ error: 'نام و نام خانوادگی کاربر را وارد کنید.' });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'رمز عبور باید بین ۶ تا ۱۲۸ کاراکتر باشد.' });
    return;
  }
  if (users.some((u) => u.username === username)) {
    res.status(409).json({ error: 'این نام کاربری قبلاً ثبت شده است.' });
    return;
  }
  if (getEnvAdminConfig().configured && username === getEnvAdminConfig().username) {
    res.status(409).json({ error: 'این نام کاربری برای سوپر ادمین رزرو شده است.' });
    return;
  }

  const { salt, hash } = hashPassword(password);
  const newUser: StoredUserRecord = {
    id: `usr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    username,
    displayName,
    role: parsedRole,
    active: true,
    passwordSalt: salt,
    passwordHash: hash,
    createdAt: new Date().toISOString(),
  };

  users = [newUser, ...users];
  writeJsonFile(USERS_FILE, users);
  res.status(201).json({ user: toManagedUser(newUser) });
});

app.patch('/api/users/:id', requireSuperAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id ?? '').trim();
  const idx = users.findIndex((u) => u.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'کاربر مورد نظر یافت نشد.' });
    return;
  }

  const target = users[idx];
  const body = (req.body ?? {}) as {
    displayName?: unknown;
    role?: unknown;
    active?: unknown;
    password?: unknown;
  };

  const nextDisplayName = body.displayName !== undefined ? safeText(body.displayName, 80) : target.displayName;
  if (nextDisplayName.length < 2) {
    res.status(400).json({ error: 'نام و نام خانوادگی معتبر نیست.' });
    return;
  }

  let nextRole: UserRole = target.role;
  if (body.role !== undefined) {
    const parsedRole = parseStrictUserRole(body.role);
    if (!parsedRole) {
      res.status(400).json({ error: 'سطح دسترسی انتخاب‌شده معتبر نیست.' });
      return;
    }
    nextRole = parsedRole;
  }
  const nextActive = typeof body.active === 'boolean' ? body.active : target.active;

  if (target.id === req.authUser?.id && (!nextActive || nextRole !== 'super_admin')) {
    res.status(400).json({ error: 'امکان غیرفعال کردن یا تغییر نقش حساب خودتان وجود ندارد.' });
    return;
  }

  const otherActiveSuperAdmins = users.some(
    (u) => u.id !== target.id && u.role === 'super_admin' && u.active,
  );
  if (
    target.role === 'super_admin' &&
    target.active &&
    (!nextActive || nextRole !== 'super_admin') &&
    !otherActiveSuperAdmins &&
    !getEnvAdminConfig().configured
  ) {
    res.status(400).json({ error: 'حداقل یک حساب سوپر ادمین فعال باید در سیستم باقی بماند.' });
    return;
  }

  let passwordSalt = target.passwordSalt;
  let passwordHash = target.passwordHash;
  if (body.password !== undefined && body.password !== '') {
    const newPass = typeof body.password === 'string' ? body.password : '';
    if (newPass.length < 6 || newPass.length > 128) {
      res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.' });
      return;
    }
    const hashed = hashPassword(newPass);
    passwordSalt = hashed.salt;
    passwordHash = hashed.hash;
  }

  const updated: StoredUserRecord = {
    ...target,
    displayName: nextDisplayName,
    role: nextRole,
    active: nextActive,
    passwordSalt,
    passwordHash,
  };

  users = users.map((u) => (u.id === target.id ? updated : u));
  writeJsonFile(USERS_FILE, users);

  if (!updated.active || passwordHash !== target.passwordHash) {
    revokeUserSessions(updated.id);
  }

  res.json({ user: toManagedUser(updated) });
});

app.delete('/api/users/:id', requireSuperAdmin, (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id ?? '').trim();
  const target = users.find((u) => u.id === id);
  if (!target) {
    res.status(404).json({ error: 'کاربر مورد نظر یافت نشد.' });
    return;
  }
  if (target.id === req.authUser?.id) {
    res.status(400).json({ error: 'امکان حذف حساب کاربری خودتان وجود ندارد.' });
    return;
  }
  const otherActiveSuperAdmins = users.some(
    (u) => u.id !== target.id && u.role === 'super_admin' && u.active,
  );
  if (
    target.role === 'super_admin' &&
    target.active &&
    !otherActiveSuperAdmins &&
    !getEnvAdminConfig().configured
  ) {
    res.status(400).json({ error: 'حداقل یک حساب سوپر ادمین فعال باید باقی بماند.' });
    return;
  }

  users = users.filter((u) => u.id !== id);
  writeJsonFile(USERS_FILE, users);
  revokeUserSessions(id);
  res.json({ ok: true });
});

// Active warehouse keepers directory (kardex_officer and super_admin, minimal safe fields for assigning batches)
app.get('/api/operators', requireKardexOrAbove, (_req: AuthenticatedRequest, res: Response) => {
  const operators: OperatorSummary[] = users
    .filter((u) => u.role === 'warehouse_keeper' && u.active)
    .map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      active: u.active,
    }));
  res.json({ operators });
});

// ---------------- Protected Kardex Operations ----------------
app.get('/api/vendors', requireAuth, (_req: Request, res: Response) => {
  const list = catalog.vendors.map(enrichVendor);
  res.json({ vendors: list, date: getTodayIso() });
});

// Kardex officer / Super admin Excel import to initialize or merge vendor inventory catalog
app.post('/api/catalog/import', requireKardexOrAbove, (req: AuthenticatedRequest, res: Response) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    res.status(400).json({ error: 'ساختار درخواست ایمپورت نامعتبر است.' });
    return;
  }
  const body = req.body as {
    vendorId?: unknown;
    newVendorName?: unknown;
    mode?: unknown;
    items?: unknown;
  };
  const mode: ImportMode = body.mode === 'merge' ? 'merge' : 'replace';
  const rawVendorId = typeof body.vendorId === 'string' ? body.vendorId.trim() : '';
  const vendorId = rawVendorId ? sanitizeVendorId(rawVendorId) : sanitizeVendorId(safeText(body.newVendorName, 60));

  const vendorBase = ensureVendorExists(vendorId, typeof body.newVendorName === 'string' ? body.newVendorName : undefined);
  if (!vendorBase) {
    res.status(400).json({ error: 'کارخانه مقصد انتخاب نشده یا نام کارخانه جدید وارد نشده است.' });
    return;
  }

  const parsed = sanitizeImportedItems(body.items, vendorBase.id, vendorBase.name);
  if (parsed.error) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const updatedItems = applyCatalogImport(vendorBase.id, parsed.items, mode);
  res.json({
    ok: true,
    vendor: enrichVendor(vendorBase),
    importedCount: parsed.items.length,
    totalCount: updatedItems.length,
    vendors: catalog.vendors.map(enrichVendor),
  });
});

// ---------------- Admin <-> Warehouse Clerk Data Exchange (Batches) ----------------
app.get('/api/batches', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const scoped = batches.filter((b) => canAccessBatch(user, b));
  res.json({ batches: scoped });
});

app.get('/api/batches/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id ?? '').trim();
  if (!ID_PATTERN.test(id)) {
    res.status(400).json({ error: 'شناسه بسته داده نامعتبر است.' });
    return;
  }
  const batch = batches.find((b) => b.id === id);
  if (!batch) {
    res.status(404).json({ error: 'بسته داده مورد نظر یافت نشد.' });
    return;
  }
  if (!canAccessBatch(req.authUser!, batch)) {
    res.status(403).json({ error: 'دسترسی به این بسته داده برای شما مجاز نیست.' });
    return;
  }
  res.json({ batch });
});

app.post('/api/batches', requireKardexOrAbove, (req: AuthenticatedRequest, res: Response) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    res.status(400).json({ error: 'ساختار درخواست ایجاد بسته داده نامعتبر است.' });
    return;
  }
  const body = req.body as {
    title?: unknown;
    vendorId?: unknown;
    newVendorName?: unknown;
    sourceFileName?: unknown;
    importMode?: unknown;
    assignedToUserId?: unknown;
    adminNote?: unknown;
    items?: unknown;
    useCurrentCatalog?: unknown;
  };

  const title = safeText(body.title, 120);
  if (title.length < 2) {
    res.status(400).json({ error: 'عنوان بسته داده را وارد کنید (حداقل ۲ کاراکتر).' });
    return;
  }

  const importMode: ImportMode = body.importMode === 'merge' ? 'merge' : 'replace';
  const rawVendorId = typeof body.vendorId === 'string' ? body.vendorId.trim() : '';
  const vendorId = rawVendorId ? sanitizeVendorId(rawVendorId) : sanitizeVendorId(safeText(body.newVendorName, 60));

  const vendorBase = ensureVendorExists(vendorId, typeof body.newVendorName === 'string' ? body.newVendorName : undefined);
  if (!vendorBase) {
    res.status(400).json({ error: 'کارخانه مقصد معتبر نیست.' });
    return;
  }

  let assignedToUserId: string | null = null;
  let assignedToName = 'همه انبارداران فعال';
  if (typeof body.assignedToUserId === 'string' && body.assignedToUserId.trim() && body.assignedToUserId !== 'all') {
    const targetId = body.assignedToUserId.trim();
    const targetUser = users.find((u) => u.id === targetId && u.role === 'warehouse_keeper' && u.active);
    if (!targetUser) {
      res.status(400).json({ error: 'انباردار انتخاب‌شده فعال یا معتبر نیست.' });
      return;
    }
    assignedToUserId = targetUser.id;
    assignedToName = targetUser.displayName;
  }

  let batchItems: WasteItem[];
  const useCurrentCatalog = Boolean(body.useCurrentCatalog);
  if (!useCurrentCatalog && body.items !== undefined) {
    const parsed = sanitizeImportedItems(body.items, vendorBase.id, vendorBase.name);
    if (parsed.error) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    batchItems = applyCatalogImport(vendorBase.id, parsed.items, importMode);
  } else {
    const currentItems = catalog.itemsByVendor[vendorBase.id] ?? [];
    if (currentItems.length === 0) {
      res.status(400).json({ error: 'برای این کارخانه هنوز هیچ کالایی مقداردهی نشده است.' });
      return;
    }
    batchItems = currentItems.map((it) => ({ ...it }));
  }

  const totalStockUnits = batchItems.reduce((sum, it) => sum + it.totalStock, 0);
  const seq = String(getNextBatchSeq(batches)).padStart(3, '0');
  const dateCompact = getTodayIso().replaceAll('-', '');
  const batchCode = `BT-${vendorBase.code}-${dateCompact}-${seq}`;
  const id = `bat-${Date.now()}-${crypto.randomBytes(5).toString('hex')}`;

  const newBatch: DataBatch = {
    id,
    batchCode,
    title,
    vendorId: vendorBase.id,
    vendorName: vendorBase.name,
    sourceFileName: safeText(body.sourceFileName, 120) || (useCurrentCatalog ? 'موجودی فعلی کاردکس' : 'excel-import.xlsx'),
    importMode,
    createdAt: new Date().toISOString(),
    createdByUserId: req.authUser!.id,
    createdByName: req.authUser!.displayName,
    assignedToUserId,
    assignedToName,
    adminNote: safeText(body.adminNote, 400),
    status: 'sent',
    itemCount: batchItems.length,
    totalStockUnits,
    items: batchItems,
    acknowledgedAt: null,
    acknowledgedByName: null,
    submittedAt: null,
    submittedByUserId: null,
    submittedByName: null,
    dispatchId: null,
    dispatchTrackingCode: null,
    resultItems: [],
    resultNote: '',
    totalDamaged: 0,
    totalUndamaged: 0,
    totalSent: 0,
    reviewedAt: null,
    reviewedByName: null,
    reviewNote: '',
  };

  batches = [newBatch, ...batches].slice(0, MAX_BATCH_HISTORY);
  writeJsonFile(BATCHES_FILE, batches);

  res.status(201).json({
    batch: newBatch,
    vendors: catalog.vendors.map(enrichVendor),
  });
});

app.post('/api/batches/:id/acknowledge', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id ?? '').trim();
  if (!ID_PATTERN.test(id)) {
    res.status(400).json({ error: 'شناسه بسته داده نامعتبر است.' });
    return;
  }
  const idx = batches.findIndex((b) => b.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'بسته داده یافت نشد.' });
    return;
  }
  const target = batches[idx];
  if (!canAccessBatch(req.authUser!, target)) {
    res.status(403).json({ error: 'دسترسی به این بسته داده برای شما مجاز نیست.' });
    return;
  }
  if (target.status === 'sent' || target.status === 'revision_requested') {
    const updated: DataBatch = {
      ...target,
      status: 'in_progress',
      acknowledgedAt: new Date().toISOString(),
      acknowledgedByName: req.authUser!.displayName,
    };
    batches = batches.map((b) => (b.id === id ? updated : b));
    writeJsonFile(BATCHES_FILE, batches);
    res.json({ batch: updated });
    return;
  }
  res.json({ batch: target });
});

app.patch('/api/batches/:id/review', requireKardexOrAbove, (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id ?? '').trim();
  if (!ID_PATTERN.test(id)) {
    res.status(400).json({ error: 'شناسه بسته داده نامعتبر است.' });
    return;
  }
  const idx = batches.findIndex((b) => b.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'بسته داده یافت نشد.' });
    return;
  }
  const target = batches[idx];
  const body = (req.body ?? {}) as { status?: unknown; reviewNote?: unknown };
  const nextStatus = body.status === 'revision_requested' ? 'revision_requested' : 'reviewed';
  const reviewNote = safeText(body.reviewNote, 400);

  const updated: DataBatch = {
    ...target,
    status: nextStatus,
    reviewedAt: new Date().toISOString(),
    reviewedByName: req.authUser!.displayName,
    reviewNote,
  };
  batches = batches.map((b) => (b.id === id ? updated : b));
  writeJsonFile(BATCHES_FILE, batches);
  res.json({ batch: updated });
});

app.delete('/api/batches/:id', requireKardexOrAbove, (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id ?? '').trim();
  if (!ID_PATTERN.test(id)) {
    res.status(400).json({ error: 'شناسه بسته داده نامعتبر است.' });
    return;
  }
  const exists = batches.some((b) => b.id === id);
  if (!exists) {
    res.status(404).json({ error: 'بسته داده یافت نشد.' });
    return;
  }
  batches = batches.filter((b) => b.id !== id);
  writeJsonFile(BATCHES_FILE, batches);
  res.json({ ok: true });
});

app.get('/api/waste-basket/:vendorId', requireAuth, (req: Request, res: Response) => {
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

app.post('/api/waste-basket/:vendorId/submit', requireAuth, (req: AuthenticatedRequest, res: Response) => {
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
    batchId?: unknown;
  };

  if (!Array.isArray(body.items)) {
    res.status(400).json({ error: 'ساختار لیست اقلام ارسالی نامعتبر است.' });
    return;
  }

  let linkedBatch: DataBatch | null = null;
  if (typeof body.batchId === 'string' && body.batchId.trim()) {
    const bid = body.batchId.trim();
    if (!ID_PATTERN.test(bid)) {
      res.status(400).json({ error: 'شناسه بسته داده نامعتبر است.' });
      return;
    }
    const found = batches.find((b) => b.id === bid);
    if (!found) {
      res.status(404).json({ error: 'بسته داده مرتبط یافت نشد.' });
      return;
    }
    if (!canAccessBatch(req.authUser!, found)) {
      res.status(403).json({ error: 'اجازه ارسال نتیجه برای این بسته داده را ندارید.' });
      return;
    }
    if (found.vendorId !== vendorId) {
      res.status(400).json({ error: 'کارخانه انتخاب‌شده با بسته داده مطابقت ندارد.' });
      return;
    }
    linkedBatch = found;
  }

  const catalogItems = linkedBatch ? linkedBatch.items : catalog.itemsByVendor[vendorId] ?? [];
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

  // Apply stock deduction to the catalog snapshot and persist
  const liveCatalogItems = catalog.itemsByVendor[vendorId] ?? [];
  const liveMap = new Map(liveCatalogItems.map((it) => [it.productCode, it]));
  for (const line of acceptedLines) {
    const liveTarget = liveMap.get(line.productCode);
    if (liveTarget) {
      liveTarget.totalStock = Math.max(0, liveTarget.totalStock - line.totalSent);
    }
  }
  writeJsonFile(CATALOG_FILE, catalog);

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
    driverName: '',
    vehiclePlate: '',
    operatorName: req.authUser?.displayName || req.authUser?.username || settings.defaultOperator,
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

  let updatedBatch: DataBatch | null = null;
  if (linkedBatch) {
    updatedBatch = {
      ...linkedBatch,
      status: 'submitted',
      submittedAt: record.submittedAt,
      submittedByUserId: req.authUser!.id,
      submittedByName: record.operatorName,
      dispatchId: record.id,
      dispatchTrackingCode: record.trackingCode,
      resultItems: acceptedLines,
      resultNote: record.note,
      totalDamaged,
      totalUndamaged,
      totalSent,
    };
    batches = batches.map((b) => (b.id === linkedBatch!.id ? updatedBatch! : b));
    writeJsonFile(BATCHES_FILE, batches);
  }

  res.status(201).json({
    dispatch: record,
    updatedVendor: enrichVendor(vendorBase),
    updatedBatch,
  });
});

app.get('/api/dispatches', requireAuth, (_req: Request, res: Response) => {
  res.json({ dispatches });
});

app.get('/api/dispatches/:id', requireAuth, (req: Request, res: Response) => {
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

app.get('/api/dispatches/:id/csv', requireKardexOrAbove, (req: Request, res: Response) => {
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

app.get('/api/settings', requireSuperAdmin, (_req: Request, res: Response) => {
  res.json({ settings });
});

app.post('/api/settings', requireSuperAdmin, (req: Request, res: Response) => {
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

app.post('/api/catalog/reset', requireSuperAdmin, (_req: Request, res: Response) => {
  catalog = buildInitialCatalog();
  writeJsonFile(CATALOG_FILE, catalog);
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
