import type { ItemDraftEntry, ParsedEntry, WasteItem } from '../types.ts';

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toEnglishDigits(input: string): string {
  let out = input;
  for (let i = 0; i < 10; i++) {
    out = out.replaceAll(PERSIAN_DIGITS[i], String(i));
    out = out.replaceAll(ARABIC_DIGITS[i], String(i));
  }
  return out;
}

export function sanitizeIntegerInput(raw: string): string {
  const en = toEnglishDigits(raw);
  const digitsOnly = en.replace(/[^\d]/g, '');
  if (digitsOnly === '') return '';
  // Strip leading zeros while keeping a single "0", and cap length to prevent integer overflow
  return digitsOnly.replace(/^0+(?=\d)/, '').slice(0, 7);
}

export function normalizeSearchText(input: string): string {
  return toEnglishDigits(input)
    .toLowerCase()
    .replaceAll('ي', 'ی')
    .replaceAll('ك', 'ک')
    .replaceAll('ة', 'ه')
    .replaceAll('\u200c', ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatFaNumber(value: number): string {
  return new Intl.NumberFormat('fa-IR').format(value);
}

export function formatFaDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatFaDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function parseDraftEntry(entry: ItemDraftEntry | undefined, totalStock: number): ParsedEntry {
  const damagedRaw = typeof entry?.damaged === 'string' ? entry.damaged : '';
  const undamagedRaw = typeof entry?.undamaged === 'string' ? entry.undamaged : '';

  const hasDamaged = damagedRaw.trim() !== '';
  const hasUndamaged = undamagedRaw.trim() !== '';
  const hasInput = hasDamaged || hasUndamaged;

  const damagedClean = toEnglishDigits(damagedRaw.trim());
  const undamagedClean = toEnglishDigits(undamagedRaw.trim());

  const damagedNum = hasDamaged ? (/^\d{1,7}$/.test(damagedClean) ? Number(damagedClean) : Number.NaN) : 0;
  const undamagedNum = hasUndamaged ? (/^\d{1,7}$/.test(undamagedClean) ? Number(undamagedClean) : Number.NaN) : 0;

  const isInvalidNumber =
    (hasDamaged && (!Number.isSafeInteger(damagedNum) || damagedNum < 0)) ||
    (hasUndamaged && (!Number.isSafeInteger(undamagedNum) || undamagedNum < 0));

  const damaged = isInvalidNumber ? 0 : damagedNum;
  const undamaged = isInvalidNumber ? 0 : undamagedNum;
  const total = damaged + undamaged;
  const remaining = totalStock - total;
  const isExceeded = !isInvalidNumber && (!Number.isSafeInteger(total) || total > totalStock);
  const exceededBy = isExceeded ? Math.max(0, total - totalStock) : 0;

  return {
    damaged,
    undamaged,
    damagedRaw,
    undamagedRaw,
    hasInput,
    total,
    remaining,
    isExceeded,
    isInvalidNumber,
    exceededBy,
  };
}

export interface SearchIndexedItem {
  item: WasteItem;
  normalizedName: string;
  normalizedCode: string;
  normalizedBarcode: string;
  normalizedCategory: string;
  normalizedBrand: string;
  normalizedZone: string;
}

export function buildSearchIndex(items: WasteItem[]): SearchIndexedItem[] {
  return items.map((item) => ({
    item,
    normalizedName: normalizeSearchText(item.name),
    normalizedCode: normalizeSearchText(item.productCode),
    normalizedBarcode: normalizeSearchText(item.barcode),
    normalizedCategory: normalizeSearchText(item.category),
    normalizedBrand: normalizeSearchText(item.brand),
    normalizedZone: normalizeSearchText(item.shelfZone),
  }));
}

export function scoreSearchMatch(indexed: SearchIndexedItem, normalizedQuery: string, tokens: string[]): number {
  if (!normalizedQuery) return 1;

  // Highest priority: exact barcode or SKU match
  if (indexed.normalizedBarcode === normalizedQuery || indexed.normalizedCode === normalizedQuery) {
    return 1000;
  }
  if (indexed.normalizedCode.startsWith(normalizedQuery)) {
    return 800;
  }
  if (indexed.normalizedBarcode.endsWith(normalizedQuery) && normalizedQuery.length >= 4) {
    return 750;
  }
  if (indexed.normalizedCode.includes(normalizedQuery)) {
    return 600;
  }
  if (indexed.normalizedName.startsWith(normalizedQuery)) {
    return 500;
  }

  const haystack = `${indexed.normalizedName} ${indexed.normalizedCategory} ${indexed.normalizedBrand} ${indexed.normalizedZone} ${indexed.normalizedCode}`;
  let score = 0;

  for (const token of tokens) {
    if (indexed.normalizedName.includes(token)) {
      score += 120;
    } else if (indexed.normalizedCode.includes(token)) {
      score += 100;
    } else if (indexed.normalizedCategory.includes(token) || indexed.normalizedBrand.includes(token)) {
      score += 60;
    } else if (indexed.normalizedZone.includes(token)) {
      score += 40;
    } else if (indexed.normalizedBarcode.includes(token)) {
      score += 80;
    } else if (!haystack.includes(token)) {
      return 0;
    }
  }

  return score;
}
