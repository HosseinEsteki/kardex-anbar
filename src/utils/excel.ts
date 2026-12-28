import * as XLSX from 'xlsx';
import type { DataBatch, WasteItem } from '../types.ts';
import { formatFaDateTime, normalizeSearchText, toEnglishDigits } from './format.ts';

export type ImportFieldKey =
  | 'productCode'
  | 'name'
  | 'totalStock'
  | 'barcode'
  | 'category'
  | 'brand'
  | 'unit'
  | 'shelfZone';

export type ColumnMapping = Record<ImportFieldKey, string>;

export interface ImportFieldMeta {
  key: ImportFieldKey;
  label: string;
  required: boolean;
}

export const PRIMARY_IMPORT_FIELDS: ImportFieldMeta[] = [
  { key: 'productCode', label: 'کد محصول', required: true },
  { key: 'name', label: 'نام محصول', required: true },
  { key: 'totalStock', label: 'موجودی', required: true },
  { key: 'category', label: 'دسته محصول', required: false },
];

export const OPTIONAL_IMPORT_FIELDS: ImportFieldMeta[] = [
  { key: 'barcode', label: 'بارکد', required: false },
  { key: 'brand', label: 'برند', required: false },
  { key: 'unit', label: 'واحد', required: false },
  { key: 'shelfZone', label: 'راهرو / قفسه', required: false },
];

export const IMPORT_FIELDS: ImportFieldMeta[] = [
  ...PRIMARY_IMPORT_FIELDS,
  ...OPTIONAL_IMPORT_FIELDS,
];

export interface ParsedSheetData {
  headers: string[];
  rows: Record<string, string>[];
}

export interface ParsedWorkbookData {
  fileName: string;
  sheetNames: string[];
  sheets: Record<string, ParsedSheetData>;
}

export interface RawImportItem {
  productCode: string;
  name: string;
  totalStock: number;
  barcode: string;
  category: string;
  brand: string;
  unit: string;
  shelfZone: string;
}

export interface ImportRowIssue {
  rowNumber: number;
  reason: string;
  productCode?: string;
}

export interface MappedImportResult {
  items: RawImportItem[];
  issues: ImportRowIssue[];
  totalStockSum: number;
}

function sanitizeExcelCell(value: string | number): string | number {
  if (typeof value === 'number') return value;
  const str = String(value);
  return /^[\s]*[=+\-@\t\r|]/.test(str) ? `'${str}` : str;
}

function cleanNumberText(raw: string): string {
  return toEnglishDigits(raw)
    .replaceAll(',', '')
    .replaceAll('٬', '')
    .replaceAll('،', '')
    .replaceAll(' ', '')
    .trim();
}

function parseQuantity(raw: string): number | null {
  const cleaned = cleanNumberText(raw);
  if (cleaned === '') return 0;
  if (!/^\d{1,7}(\.\d+)?$/.test(cleaned)) return null;
  const parsed = Math.round(Number(cleaned));
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 1_000_000) return null;
  return parsed;
}

function extractSheetData(worksheet: XLSX.WorkSheet): ParsedSheetData {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: '',
    raw: false,
  });

  // Find the first non-empty row as header
  const headerIdx = matrix.findIndex(
    (row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== ''),
  );
  if (headerIdx === -1) return { headers: [], rows: [] };

  const rawHeaders = matrix[headerIdx] as unknown[];
  const headers: string[] = [];
  const usedNames = new Map<string, number>();

  rawHeaders.forEach((cell, idx) => {
    const base = String(cell ?? '').trim() || `ستون ${idx + 1}`;
    const count = usedNames.get(base) ?? 0;
    usedNames.set(base, count + 1);
    headers.push(count === 0 ? base : `${base} (${count + 1})`);
  });

  const rows: Record<string, string>[] = [];
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const rawRow = matrix[r];
    if (!Array.isArray(rawRow)) continue;
    const obj: Record<string, string> = {};
    let hasValue = false;
    headers.forEach((header, colIdx) => {
      const val = String(rawRow[colIdx] ?? '').trim();
      if (val !== '') hasValue = true;
      obj[header] = val;
    });
    if (hasValue) rows.push(obj);
  }

  return { headers, rows };
}

export async function parseExcelFile(file: File): Promise<ParsedWorkbookData> {
  const maxBytes = 8 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error('حجم فایل اکسل نباید بیشتر از ۸ مگابایت باشد.');
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  if (!workbook.SheetNames.length) {
    throw new Error('فایل اکسل انتخاب‌شده هیچ شیت معتبری ندارد.');
  }

  const sheets: Record<string, ParsedSheetData> = {};
  for (const name of workbook.SheetNames) {
    sheets[name] = extractSheetData(workbook.Sheets[name]);
  }

  return {
    fileName: file.name,
    sheetNames: workbook.SheetNames,
    sheets,
  };
}

const COLUMN_HINTS: Record<ImportFieldKey, string[]> = {
  productCode: ['کد محصول', 'کدمحصول', 'کد کالا', 'کد', 'productcode', 'product_code', 'sku', 'code', 'id'],
  name: ['نام محصول', 'نام کالا', 'شرح کالا', 'شرح محصول', 'شرح', 'عنوان', 'name', 'productname', 'product_name', 'title'],
  totalStock: ['موجودی', 'موجودی کل', 'تعداد کل', 'تعداد', 'مقدار', 'totalstock', 'stock', 'qty', 'quantity', 'count', 'balance'],
  barcode: ['بارکد', 'barcode', 'ean', 'gtin'],
  category: [
    'دسته محصول',
    'دسته ی محصول',
    'دسته بندی محصول',
    'دسته‌بندی محصول',
    'دسته بندی',
    'دسته‌بندی',
    'دسته',
    'گروه کالایی',
    'گروه کالا',
    'گروه محصول',
    'گروه',
    'category',
    'group',
  ],
  brand: ['برند', 'مارک', 'brand'],
  unit: ['واحد', 'unit', 'uom'],
  shelfZone: ['آدرس قفسه', 'راهرو', 'قفسه', 'محل', 'zone', 'shelf', 'location', 'aisle'],
};

export function guessColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {
    productCode: '',
    name: '',
    totalStock: '',
    barcode: '',
    category: '',
    brand: '',
    unit: '',
    shelfZone: '',
  };

  const normalizedHeaders = headers.map((h) => ({
    raw: h,
    norm: normalizeSearchText(h),
  }));

  const used = new Set<string>();

  for (const field of IMPORT_FIELDS) {
    const hints = COLUMN_HINTS[field.key].map(normalizeSearchText);
    // Exact match first
    const exact = normalizedHeaders.find(
      (h) => !used.has(h.raw) && hints.some((hint) => h.norm === hint),
    );
    if (exact) {
      mapping[field.key] = exact.raw;
      used.add(exact.raw);
      continue;
    }
    // Partial match second
    const partial = normalizedHeaders.find(
      (h) => !used.has(h.raw) && hints.some((hint) => hint.length >= 2 && h.norm.includes(hint)),
    );
    if (partial) {
      mapping[field.key] = partial.raw;
      used.add(partial.raw);
    }
  }

  return mapping;
}

export function buildMappedItems(
  rows: Record<string, string>[],
  mapping: ColumnMapping,
): MappedImportResult {
  const items: RawImportItem[] = [];
  const issues: ImportRowIssue[] = [];
  const seenCodes = new Set<string>();
  let totalStockSum = 0;

  if (!mapping.productCode || !mapping.name || !mapping.totalStock) {
    return {
      items: [],
      issues: [{ rowNumber: 0, reason: 'لطفاً ستون‌های الزامی «کد محصول»، «نام محصول» و «موجودی» را مشخص کنید.' }],
      totalStockSum: 0,
    };
  }

  rows.forEach((row, idx) => {
    const rowNumber = idx + 2; // +1 for 1-index, +1 for header row
    const productCode = toEnglishDigits(row[mapping.productCode] ?? '').trim().slice(0, 64);
    const name = (row[mapping.name] ?? '').trim().slice(0, 160);
    const stockRaw = row[mapping.totalStock] ?? '';

    if (!productCode || !name) {
      issues.push({
        rowNumber,
        productCode: productCode || undefined,
        reason: 'کد کالا یا نام کالا خالی است.',
      });
      return;
    }

    if (seenCodes.has(productCode)) {
      issues.push({
        rowNumber,
        productCode,
        reason: `کد کالا «${productCode}» تکراری است و نادیده گرفته شد.`,
      });
      return;
    }

    const totalStock = parseQuantity(stockRaw);
    if (totalStock === null) {
      issues.push({
        rowNumber,
        productCode,
        reason: `مقدار موجودی «${stockRaw}» نامعتبر است.`,
      });
      return;
    }

    seenCodes.add(productCode);
    totalStockSum += totalStock;

    items.push({
      productCode,
      name,
      totalStock,
      barcode: mapping.barcode ? toEnglishDigits(row[mapping.barcode] ?? '').trim().slice(0, 64) || productCode : productCode,
      category: mapping.category ? (row[mapping.category] ?? '').trim().slice(0, 80) || 'عمومی' : 'عمومی',
      brand: mapping.brand ? (row[mapping.brand] ?? '').trim().slice(0, 80) || 'سولیکو' : 'سولیکو',
      unit: mapping.unit ? (row[mapping.unit] ?? '').trim().slice(0, 32) || 'عدد' : 'عدد',
      shelfZone: mapping.shelfZone ? (row[mapping.shelfZone] ?? '').trim().slice(0, 80) || 'نامشخص' : 'نامشخص',
    });
  });

  return { items, issues, totalStockSum };
}

function applySheetRtl(ws: XLSX.WorkSheet, widths: number[]): void {
  ws['!views'] = [{ rightToLeft: true }];
  ws['!cols'] = widths.map((wch) => ({ wch }));
}

export function downloadSampleExcelTemplate(): void {
  const sampleRows = [
    {
      'کد محصول': '101001',
      'نام محصول': 'ماست همزده پرچرب کاله ۵۰۰ گرمی',
      'موجودی': 120,
      'دسته محصول': 'ماست و دوغ',
    },
    {
      'کد محصول': '101002',
      'نام محصول': 'شیر تازه کم‌چرب کاله ۱ لیتری',
      'موجودی': 85,
      'دسته محصول': 'شیر',
    },
    {
      'کد محصول': '101003',
      'نام محصول': 'پنیر لبنه کم‌نمک کاله ۳۵۰ گرمی',
      'موجودی': 64,
      'دسته محصول': 'پنیر',
    },
    {
      'کد محصول': '101004',
      'نام محصول': 'خامه صبحانه ساده کاله ۲۰۰ گرمی',
      'موجودی': 42,
      'دسته محصول': 'کره و خامه',
    },
    {
      'کد محصول': '101005',
      'نام محصول': 'دنت شکلاتی کاله ۱۰۰ گرمی',
      'موجودی': 150,
      'دسته محصول': 'دسر و پودینگ',
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  applySheetRtl(ws, [16, 36, 14, 18]);
  XLSX.utils.book_append_sheet(wb, ws, 'محصولات ضایعات');
  XLSX.writeFile(wb, 'solico-template-import.xlsx');
}

export function exportBatchResultExcel(batch: DataBatch): void {
  const wb = XLSX.utils.book_new();

  const summaryRows = [
    { 'عنوان': 'کد بسته داده', 'مقدار': sanitizeExcelCell(batch.batchCode) },
    { 'عنوان': 'عنوان ضایعات ارسالی', 'مقدار': sanitizeExcelCell(batch.title) },
    { 'عنوان': 'مقصد ارسال', 'مقدار': sanitizeExcelCell(batch.vendorName) },
    { 'عنوان': 'فایل اکسل مبدأ', 'مقدار': sanitizeExcelCell(batch.sourceFileName) },
    { 'عنوان': 'مسئول کاردکس', 'مقدار': sanitizeExcelCell(batch.createdByName) },
    { 'عنوان': 'تاریخ ارسال', 'مقدار': sanitizeExcelCell(formatFaDateTime(batch.createdAt)) },
    { 'عنوان': 'انباردار', 'مقدار': sanitizeExcelCell(batch.submittedByName || batch.assignedToName) },
    { 'عنوان': 'تاریخ دریافت نتیجه', 'مقدار': sanitizeExcelCell(batch.submittedAt ? formatFaDateTime(batch.submittedAt) : 'در انتظار') },
    { 'عنوان': 'شماره پیگیری حواله', 'مقدار': sanitizeExcelCell(batch.dispatchTrackingCode || '-') },
    { 'عنوان': 'تعداد کل اقلام', 'مقدار': batch.itemCount },
    { 'عنوان': 'جمع موجودی', 'مقدار': batch.totalStockUnits },
    { 'عنوان': 'جمع تعداد آسیب دیده', 'مقدار': batch.totalDamaged },
    { 'عنوان': 'جمع تعداد آسیب ندیده', 'مقدار': batch.totalUndamaged },
    { 'عنوان': 'جمع کل ثبت‌شده', 'مقدار': batch.totalSent },
    { 'عنوان': 'توضیحات مسئول کاردکس', 'مقدار': sanitizeExcelCell(batch.adminNote || '-') },
    { 'عنوان': 'توضیحات انباردار', 'مقدار': sanitizeExcelCell(batch.resultNote || '-') },
  ];

  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  applySheetRtl(summarySheet, [24, 38]);
  XLSX.utils.book_append_sheet(wb, summarySheet, 'خلاصه بسته');

  const resultMap = new Map(batch.resultItems.map((it) => [it.productCode, it]));
  const detailRows = batch.items.map((item) => {
    const res = resultMap.get(item.productCode);
    const damaged = res?.damaged ?? 0;
    const undamaged = res?.undamaged ?? 0;
    const totalSent = res?.totalSent ?? 0;
    return {
      'کد محصول': sanitizeExcelCell(item.productCode),
      'نام محصول': sanitizeExcelCell(item.name),
      'موجودی': item.totalStock,
      'دسته محصول': sanitizeExcelCell(item.category),
      'تعداد آسیب دیده': damaged,
      'تعداد آسیب ندیده': undamaged,
      'جمع ارسالی': totalSent,
      'مانده': Math.max(0, item.totalStock - totalSent),
      'وضعیت ثبت': res ? 'ثبت شده' : 'بدون مقدار',
    };
  });

  const detailSheet = XLSX.utils.json_to_sheet(detailRows);
  applySheetRtl(detailSheet, [14, 36, 12, 18, 16, 16, 14, 12, 14]);
  XLSX.utils.book_append_sheet(wb, detailSheet, 'دیتای دریافتی');

  const safeFile = batch.batchCode.replace(/[^a-zA-Z0-9_-]/g, '');
  XLSX.writeFile(wb, `solico-batch-${safeFile}.xlsx`);
}

export function exportCatalogExcel(vendorName: string, items: WasteItem[]): void {
  const rows = items.map((item) => ({
    'کد کالا': sanitizeExcelCell(item.productCode),
    'نام کالا': sanitizeExcelCell(item.name),
    'بارکد': sanitizeExcelCell(item.barcode),
    'گروه کالایی': sanitizeExcelCell(item.category),
    'برند': sanitizeExcelCell(item.brand),
    'واحد': sanitizeExcelCell(item.unit),
    'موجودی کل': item.totalStock,
    'راهرو / قفسه': sanitizeExcelCell(item.shelfZone),
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  applySheetRtl(ws, [14, 36, 18, 16, 12, 10, 14, 20]);
  XLSX.utils.book_append_sheet(wb, ws, vendorName.slice(0, 28) || 'موجودی');
  XLSX.writeFile(wb, 'solico-kardex-export.xlsx');
}
