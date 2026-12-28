import crypto from 'crypto';
import type { AuthUser, ManagedUser, UserRole } from '../src/types.ts';

export interface StoredUserRecord {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
}

export interface SessionEntry {
  token: string;
  user: AuthUser;
  expiresAt: number;
}

export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,40}$/;

export function normalizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

export function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64);
  return { salt, hash: derived.toString('hex') };
}

export function verifyPassword(password: string, saltHex: string, storedHashHex: string): boolean {
  try {
    const derived = crypto.scryptSync(password, saltHex, 64);
    const stored = Buffer.from(storedHashHex, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const aHash = crypto.createHash('sha256').update(a, 'utf8').digest();
  const bHash = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

export function toPublicAuthUser(record: StoredUserRecord): AuthUser {
  return {
    id: record.id,
    username: record.username,
    displayName: record.displayName,
    role: record.role,
  };
}

export function toManagedUser(record: StoredUserRecord): ManagedUser {
  return {
    id: record.id,
    username: record.username,
    displayName: record.displayName,
    role: record.role,
    active: record.active,
    createdAt: record.createdAt,
  };
}

export function parseStrictUserRole(raw: unknown): UserRole | null {
  if (raw === 'warehouse_keeper' || raw === 'kardex_officer' || raw === 'super_admin') {
    return raw;
  }
  return null;
}

export function normalizeStoredRole(raw: unknown): UserRole | null {
  if (raw === 'super_admin' || raw === 'admin') return 'super_admin';
  if (raw === 'kardex_officer') return 'kardex_officer';
  if (raw === 'warehouse_keeper' || raw === 'operator') return 'warehouse_keeper';
  return null;
}

export function sanitizeStoredUsers(raw: unknown): { users: StoredUserRecord[]; migrated: boolean } {
  if (!Array.isArray(raw)) return { users: [], migrated: false };
  const out: StoredUserRecord[] = [];
  const seen = new Set<string>();
  let migrated = false;
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<StoredUserRecord> & { role?: unknown };
    const normalizedRole = normalizeStoredRole(rec.role);
    if (
      typeof rec.id !== 'string' ||
      typeof rec.username !== 'string' ||
      typeof rec.displayName !== 'string' ||
      !normalizedRole ||
      typeof rec.active !== 'boolean' ||
      typeof rec.passwordSalt !== 'string' ||
      typeof rec.passwordHash !== 'string' ||
      typeof rec.createdAt !== 'string'
    ) {
      continue;
    }
    if (rec.role !== normalizedRole) {
      migrated = true;
    }
    const uname = normalizeUsername(rec.username);
    if (!USERNAME_PATTERN.test(uname) || seen.has(uname)) continue;
    seen.add(uname);
    out.push({
      id: rec.id,
      username: uname,
      displayName: rec.displayName.trim().slice(0, 80),
      role: normalizedRole,
      active: rec.active,
      passwordSalt: rec.passwordSalt,
      passwordHash: rec.passwordHash,
      createdAt: rec.createdAt,
    });
  }
  return { users: out, migrated };
}

export function getEnvAdminConfig(): { configured: boolean; username: string; passcode: string } {
  const passcode = (process.env.ADMIN_PASSCODE ?? '').trim();
  const username = normalizeUsername(process.env.ADMIN_USERNAME) || 'admin';
  return {
    configured: passcode.length > 0,
    username,
    passcode,
  };
}

export function createSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}
