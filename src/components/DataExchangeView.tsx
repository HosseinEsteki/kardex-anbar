import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Inbox,
  Play,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  BatchStatus,
  DataBatch,
  ImportMode,
  OperatorSummary,
  Vendor,
  WasteItem,
} from '../types.ts';
import {
  OPTIONAL_IMPORT_FIELDS,
  PRIMARY_IMPORT_FIELDS,
  buildMappedItems,
  downloadSampleExcelTemplate,
  exportBatchResultExcel,
  exportCatalogExcel,
  guessColumnMapping,
  parseExcelFile,
  type ColumnMapping,
  type ImportFieldKey,
  type ParsedWorkbookData,
  type RawImportItem,
} from '../utils/excel.ts';
import { formatFaDateTime, formatFaNumber } from '../utils/format.ts';

interface DataExchangeViewProps {
  canManageKardex: boolean;
  vendors: Vendor[];
  selectedVendorId: string;
  currentVendorItems: WasteItem[];
  operators: OperatorSummary[];
  batches: DataBatch[];
  loadingBatches: boolean;
  activeBatchId: string | null;
  onRefreshBatches: () => void;
  onImportCatalogOnly: (payload: {
    vendorId: string;
    newVendorName?: string;
    mode: ImportMode;
    items: RawImportItem[];
  }) => Promise<void>;
  onCreateBatch: (payload: {
    title: string;
    vendorId: string;
    newVendorName?: string;
    sourceFileName: string;
    importMode: ImportMode;
    assignedToUserId: string;
    adminNote: string;
    items?: RawImportItem[];
    useCurrentCatalog: boolean;
  }) => Promise<void>;
  onOpenBatch: (batch: DataBatch) => Promise<void>;
  onReviewBatch: (
    batchId: string,
    status: 'reviewed' | 'revision_requested',
    reviewNote: string,
  ) => Promise<void>;
  onDeleteBatch: (batchId: string) => Promise<void>;
}

const STATUS_META: Record<BatchStatus, { label: string; className: string }> = {
  sent: { label: 'ارسال شده', className: 'text-[#0F2942] font-semibold' },
  in_progress: { label: 'در حال ثبت', className: 'text-[#B45309] font-semibold' },
  submitted: { label: 'دریافت شده از انباردار', className: 'text-[#0D7A5F] font-semibold' },
  reviewed: { label: 'تایید نهایی شده', className: 'text-[#0D7A5F] font-semibold' },
  revision_requested: { label: 'نیاز به اصلاح', className: 'text-red-700 font-semibold' },
};

type AdminSubTab = 'compose' | 'tracking';
type AdminBatchFilter = 'all' | 'pending' | 'received' | 'reviewed';
type OperatorBatchFilter = 'all' | 'pending' | 'done';

export function DataExchangeView({
  canManageKardex,
  vendors,
  selectedVendorId,
  currentVendorItems,
  operators,
  batches,
  loadingBatches,
  activeBatchId,
  onRefreshBatches,
  onImportCatalogOnly,
  onCreateBatch,
  onOpenBatch,
  onReviewBatch,
  onDeleteBatch,
}: DataExchangeViewProps) {
  const [adminTab, setAdminTab] = useState<AdminSubTab>('tracking');
  const [sourceMode, setSourceMode] = useState<'excel' | 'catalog'>('excel');

  // Excel import state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [workbook, setWorkbook] = useState<ParsedWorkbookData | null>(null);
  const [activeSheet, setActiveSheet] = useState<string>('');
  const [mapping, setMapping] = useState<ColumnMapping>({
    productCode: '',
    name: '',
    totalStock: '',
    barcode: '',
    category: '',
    brand: '',
    unit: '',
    shelfZone: '',
  });
  const [parseError, setParseError] = useState<string | null>(null);
  const [showIssues, setShowIssues] = useState(false);
  const [showOptionalFields, setShowOptionalFields] = useState(false);

  // Dispatch form state
  const [targetVendorId, setTargetVendorId] = useState<string>(selectedVendorId || vendors[0]?.id || 'amol-dairy');
  const [creatingNewVendor, setCreatingNewVendor] = useState(false);
  const [newVendorName, setNewVendorName] = useState('');
  const [importMode, setImportMode] = useState<ImportMode>('replace');
  const [batchTitle, setBatchTitle] = useState('');
  const [assignedToUserId, setAssignedToUserId] = useState<string>('all');
  const [adminNote, setAdminNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Batch list / tracking state
  const [adminFilter, setAdminFilter] = useState<AdminBatchFilter>('all');
  const [operatorFilter, setOperatorFilter] = useState<OperatorBatchFilter>('all');
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const activeSheetData = workbook && activeSheet ? workbook.sheets[activeSheet] : undefined;

  const mappedResult = useMemo(() => {
    if (!activeSheetData) return null;
    return buildMappedItems(activeSheetData.rows, mapping);
  }, [activeSheetData, mapping]);

  const stats = useMemo(() => {
    let pending = 0;
    let received = 0;
    let reviewed = 0;
    for (const b of batches) {
      if (b.status === 'sent' || b.status === 'in_progress' || b.status === 'revision_requested') pending++;
      else if (b.status === 'submitted') received++;
      else if (b.status === 'reviewed') reviewed++;
    }
    return { total: batches.length, pending, received, reviewed };
  }, [batches]);

  const filteredAdminBatches = useMemo(() => {
    return batches.filter((b) => {
      if (adminFilter === 'pending') {
        return b.status === 'sent' || b.status === 'in_progress' || b.status === 'revision_requested';
      }
      if (adminFilter === 'received') return b.status === 'submitted';
      if (adminFilter === 'reviewed') return b.status === 'reviewed';
      return true;
    });
  }, [batches, adminFilter]);

  const filteredOperatorBatches = useMemo(() => {
    return batches.filter((b) => {
      if (operatorFilter === 'pending') {
        return b.status === 'sent' || b.status === 'in_progress' || b.status === 'revision_requested';
      }
      if (operatorFilter === 'done') return b.status === 'submitted' || b.status === 'reviewed';
      return true;
    });
  }, [batches, operatorFilter]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setParseError(null);
    setFormError(null);
    setFormSuccess(null);
    setShowIssues(false);

    const ext = file.name.toLowerCase();
    if (!ext.endsWith('.xlsx') && !ext.endsWith('.xls') && !ext.endsWith('.csv')) {
      setParseError('فقط فایل‌های اکسل با پسوند xlsx، xls یا csv پشتیبانی می‌شوند.');
      return;
    }

    try {
      const parsed = await parseExcelFile(file);
      const firstSheet = parsed.sheetNames[0];
      const sheetData = parsed.sheets[firstSheet];
      if (!sheetData || sheetData.headers.length === 0) {
        setParseError('فایل اکسل انتخاب‌شده خالی است.');
        return;
      }
      setWorkbook(parsed);
      setActiveSheet(firstSheet);
      setMapping(guessColumnMapping(sheetData.headers));

      const baseTitle = file.name.replace(/\.(xlsx|xls|csv)$/i, '').replace(/[_-]+/g, ' ').trim();
      setBatchTitle((prev) => prev.trim() || `ضایعات ارسالی — ${baseTitle}`.slice(0, 100));
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'خواندن فایل اکسل ناموفق بود.');
    }
  };

  const handleSheetChange = (sheetName: string) => {
    setActiveSheet(sheetName);
    const data = workbook?.sheets[sheetName];
    if (data) {
      setMapping(guessColumnMapping(data.headers));
    }
    setShowIssues(false);
  };

  const updateMapping = (key: ImportFieldKey, value: string) => {
    setMapping((prev) => ({ ...prev, [key]: value }));
  };

  const clearWorkbook = () => {
    setWorkbook(null);
    setActiveSheet('');
    setParseError(null);
    setShowIssues(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleImportOnly = async () => {
    setFormError(null);
    setFormSuccess(null);
    if (!mappedResult || mappedResult.items.length === 0) {
      setFormError('ابتدا فایل اکسل معتبر را بارگذاری و ستون‌های الزامی را تنظیم کنید.');
      return;
    }
    if (creatingNewVendor && newVendorName.trim().length < 2) {
      setFormError('نام کارخانه یا انبار جدید را وارد کنید.');
      return;
    }

    setSubmitting(true);
    try {
      await onImportCatalogOnly({
        vendorId: creatingNewVendor ? '' : targetVendorId,
        newVendorName: creatingNewVendor ? newVendorName.trim() : undefined,
        mode: importMode,
        items: mappedResult.items,
      });
      setFormSuccess(
        `${formatFaNumber(mappedResult.items.length)} کالا با موفقیت در کاردکس مقداردهی و ذخیره شد.`,
      );
      if (creatingNewVendor) {
        setCreatingNewVendor(false);
        setNewVendorName('');
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در مقداردهی کاردکس');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const title = batchTitle.trim();
    if (title.length < 2) {
      setFormError('لطفاً عنوان بسته داده را وارد کنید.');
      return;
    }
    if (creatingNewVendor && newVendorName.trim().length < 2) {
      setFormError('نام کارخانه یا انبار جدید را وارد کنید.');
      return;
    }
    if (sourceMode === 'excel' && (!mappedResult || mappedResult.items.length === 0)) {
      setFormError('ابتدا فایل اکسل معتبر را بارگذاری کنید یا گزینه «ارسال موجودی فعلی کاردکس» را انتخاب نمایید.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateBatch({
        title,
        vendorId: creatingNewVendor ? '' : targetVendorId,
        newVendorName: creatingNewVendor ? newVendorName.trim() : undefined,
        sourceFileName: sourceMode === 'excel' ? workbook?.fileName || 'excel-import.xlsx' : 'موجودی فعلی کاردکس',
        importMode,
        assignedToUserId,
        adminNote: adminNote.trim(),
        items: sourceMode === 'excel' ? mappedResult?.items : undefined,
        useCurrentCatalog: sourceMode === 'catalog',
      });
      setFormSuccess('ضایعات ارسالی با موفقیت ثبت و برای انباردار ارسال شد.');
      setBatchTitle('');
      setAdminNote('');
      setShowOptionalFields(false);
      if (creatingNewVendor) {
        setCreatingNewVendor(false);
        setNewVendorName('');
      }
      if (sourceMode === 'excel') clearWorkbook();
      setAdminTab('tracking');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ارسال بسته داده');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReview = async (batchId: string, status: 'reviewed' | 'revision_requested') => {
    setReviewingId(batchId);
    try {
      await onReviewBatch(batchId, status, reviewDrafts[batchId] ?? '');
      setReviewDrafts((prev) => ({ ...prev, [batchId]: '' }));
    } finally {
      setReviewingId(null);
    }
  };

  const handleOpenOperatorBatch = async (batch: DataBatch) => {
    setOpeningId(batch.id);
    try {
      await onOpenBatch(batch);
    } finally {
      setOpeningId(null);
    }
  };

  const handleStartNewBatch = () => {
    setFormError(null);
    setFormSuccess(null);
    setSourceMode('excel');
    setAdminTab('compose');
  };

  const targetVendorObj = vendors.find((v) => v.id === targetVendorId);
  const canExportCurrentVendor = currentVendorItems.length > 0;

  // ---------------- Warehouse Keeper View ----------------
  if (!canManageKardex) {
    return (
      <div className="space-y-5">
        <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">بسته‌های داده دریافتی از مسئول کاردکس</h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              لیست‌هایی که مسئول کاردکس با اکسل مقداردهی و برای شما ارسال کرده است در اینجا قرار می‌گیرند. پس از ثبت مقادیر و تایید نهایی، دیتا مستقیم برای بررسی کاردکس ارسال می‌شود.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshBatches}
            className="min-h-[42px] px-4 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>بروزرسانی لیست</span>
          </button>
        </section>

        {/* Filter bar */}
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-fit">
          {(
            [
              { id: 'all', label: `همه (${formatFaNumber(batches.length)})` },
              { id: 'pending', label: `نیاز به ثبت (${formatFaNumber(stats.pending)})` },
              { id: 'done', label: `ارسال‌شده (${formatFaNumber(stats.received + stats.reviewed)})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setOperatorFilter(tab.id)}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                operatorFilter === tab.id
                  ? 'bg-white text-[#0F2942] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loadingBatches && batches.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
            در حال دریافت بسته‌های داده...
          </div>
        ) : filteredOperatorBatches.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-2">
            <Inbox className="w-8 h-8 text-slate-400 mx-auto" />
            <h3 className="text-base font-bold text-slate-900">بسته‌ای در این بخش نیست</h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              هر زمان مسئول کاردکس یا سوپر ادمین فایل اکسل جدیدی را مقداردهی و برای شما ارسال کند، در این بخش نمایش داده می‌شود.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredOperatorBatches.map((batch) => {
              const meta = STATUS_META[batch.status];
              const isActionable =
                batch.status === 'sent' ||
                batch.status === 'in_progress' ||
                batch.status === 'revision_requested';
              const isActive = activeBatchId === batch.id;
              const isOpen = expandedBatchId === batch.id;

              return (
                <article
                  key={batch.id}
                  className="rounded-2xl bg-white border border-slate-200 overflow-hidden"
                >
                  <div className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm sm:text-base font-bold text-slate-900">
                        {batch.title}
                        {isActive && (
                          <span className="text-xs font-medium text-[#0D7A5F] ms-2">
                            (در حال کار روی این بسته)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="font-mono text-[#0F2942]">{batch.batchCode}</span>
                        <span aria-hidden="true">·</span>
                        <span>{batch.vendorName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatFaNumber(batch.itemCount)} کالا</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatFaDateTime(batch.createdAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span className={meta.className}>{meta.label}</span>
                      </div>
                      {batch.adminNote && (
                        <p className="text-xs text-slate-700 pt-1">
                          توضیح کاردکس: {batch.adminNote}
                        </p>
                      )}
                      {batch.status === 'revision_requested' && batch.reviewNote && (
                        <p className="text-xs text-red-700 font-medium pt-1">
                          پیام اصلاح: {batch.reviewNote}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isActionable ? (
                        <button
                          type="button"
                          disabled={openingId === batch.id}
                          onClick={() => void handleOpenOperatorBatch(batch)}
                          className="min-h-[42px] px-4 rounded-xl bg-[#0F2942] text-white text-xs font-semibold hover:bg-[#163B5E] disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>
                            {openingId === batch.id
                              ? 'در حال باز کردن...'
                              : batch.status === 'sent'
                                ? 'دریافت و شروع ثبت'
                                : batch.status === 'revision_requested'
                                  ? 'اصلاح و ارسال مجدد'
                                  : 'ادامه ثبت مقادیر'}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setExpandedBatchId(isOpen ? null : batch.id)}
                          className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5"
                        >
                          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          <span>مشاهده دیتای ارسالی</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {isOpen && batch.resultItems.length > 0 && (
                    <div className="border-t border-slate-100 p-4 sm:p-5 bg-slate-50/50">
                      <div className="text-xs text-slate-600 mb-3 tabular-nums">
                        جمع آسیب ندیده: <strong className="text-[#0D7A5F]">{formatFaNumber(batch.totalUndamaged)}</strong>
                        <span className="mx-2" aria-hidden="true">·</span>
                        جمع آسیب دیده: <strong className="text-[#B45309]">{formatFaNumber(batch.totalDamaged)}</strong>
                        <span className="mx-2" aria-hidden="true">·</span>
                        جمع کل ارسالی: <strong className="text-[#0F2942]">{formatFaNumber(batch.totalSent)}</strong>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                        <table className="w-full text-xs text-start">
                          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                            <tr>
                              <th className="py-2.5 px-3 text-start font-semibold">کد محصول</th>
                              <th className="py-2.5 px-3 text-start font-semibold">نام محصول</th>
                              <th className="py-2.5 px-3 text-center font-semibold">موجودی</th>
                              <th className="py-2.5 px-3 text-start font-semibold">دسته محصول</th>
                              <th className="py-2.5 px-3 text-center font-semibold text-[#B45309]">تعداد آسیب دیده</th>
                              <th className="py-2.5 px-3 text-center font-semibold text-[#0D7A5F]">تعداد آسیب ندیده</th>
                              <th className="py-2.5 px-3 text-end font-semibold">جمع ارسالی</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 tabular-nums">
                            {batch.resultItems.map((item) => (
                              <tr key={item.productCode}>
                                <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{item.productCode}</td>
                                <td className="py-2 px-3 font-medium text-slate-900 min-w-[180px]">{item.name}</td>
                                <td className="py-2 px-3 text-center text-slate-600">{formatFaNumber(item.totalStockBefore)}</td>
                                <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{item.category}</td>
                                <td className="py-2 px-3 text-center font-semibold text-[#B45309]">{formatFaNumber(item.damaged)}</td>
                                <td className="py-2 px-3 text-center font-semibold text-[#0D7A5F]">{formatFaNumber(item.undamaged)}</td>
                                <td className="py-2 px-3 text-end font-bold text-[#0F2942]">{formatFaNumber(item.totalSent)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ---------------- Kardex Officer / Super Admin View ----------------
  return (
    <div className="space-y-5">
      {/* Header & KPI strip */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">ضایعات ارسالی و تبادل با انباردار</h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              مقصد ارسال را انتخاب کنید، فایل اکسل محصولات و موجودی را برای انباردار بفرستید و پس از ثبت مقادیر، خروجی اکسل دریافت کنید.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleStartNewBatch}
              className="min-h-[42px] px-4 rounded-xl bg-[#0F2942] text-white text-xs sm:text-sm font-semibold hover:bg-[#163B5E] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>تعریف ضایعات ارسالی جدید</span>
            </button>
            <button
              type="button"
              onClick={downloadSampleExcelTemplate}
              className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>دانلود قالب اکسل</span>
            </button>
            {canExportCurrentVendor && (
              <button
                type="button"
                onClick={() =>
                  exportCatalogExcel(
                    vendors.find((v) => v.id === selectedVendorId)?.shortName || 'kardex',
                    currentVendorItems,
                  )
                }
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>خروجی موجودی</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
          <div className="rounded-xl bg-slate-50 px-3.5 py-3">
            <div className="text-xs text-slate-500">کل بسته‌های ارسالی</div>
            <div className="mt-1 text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
              {formatFaNumber(stats.total)}
            </div>
          </div>
          <div className="rounded-xl bg-[#FFF9F0] px-3.5 py-3">
            <div className="text-xs text-[#B45309]">در انتظار پاسخ انباردار</div>
            <div className="mt-1 text-lg sm:text-xl font-bold text-[#B45309] tabular-nums">
              {formatFaNumber(stats.pending)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setAdminTab('tracking');
              setAdminFilter('received');
            }}
            className="text-start rounded-xl bg-[#F4FAF8] hover:bg-[#E7F5F0] px-3.5 py-3 transition-colors"
          >
            <div className="text-xs text-[#0D7A5F]">دیتای دریافتی جدید</div>
            <div className="mt-1 text-lg sm:text-xl font-bold text-[#0D7A5F] tabular-nums">
              {formatFaNumber(stats.received)}
            </div>
          </button>
          <div className="rounded-xl bg-slate-50 px-3.5 py-3">
            <div className="text-xs text-slate-500">تایید نهایی شده</div>
            <div className="mt-1 text-lg sm:text-xl font-bold text-[#0F2942] tabular-nums">
              {formatFaNumber(stats.reviewed)}
            </div>
          </div>
        </div>
      </section>

      {/* Primary sub-tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-fit">
        <button
          type="button"
          onClick={() => setAdminTab('tracking')}
          className={`min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
            adminTab === 'tracking'
              ? 'bg-white text-[#0F2942] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          بسته‌ها و نتایج دریافتی ({formatFaNumber(stats.total)})
        </button>
        <button
          type="button"
          onClick={handleStartNewBatch}
          className={`min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
            adminTab === 'compose'
              ? 'bg-white text-[#0F2942] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          تعریف ضایعات ارسالی جدید
        </button>
      </div>

      {adminTab === 'compose' && (
        <form onSubmit={handleSendBatch} className="space-y-4">
          {/* Step 1: Destination & Recipient */}
          <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              ۱. انتخاب مقصد ارسال و انباردار
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="batch-vendor" className="block text-xs font-semibold text-slate-700">
                    مقصد ارسال
                  </label>
                  {sourceMode === 'excel' && (
                    <button
                      type="button"
                      onClick={() => setCreatingNewVendor((prev) => !prev)}
                      className="text-xs font-medium text-[#0F2942] underline"
                    >
                      {creatingNewVendor ? 'انتخاب از لیست موجود' : 'تعریف مقصد جدید'}
                    </button>
                  )}
                </div>
                {creatingNewVendor && sourceMode === 'excel' ? (
                  <input
                    id="batch-vendor"
                    type="text"
                    value={newVendorName}
                    onChange={(e) => setNewVendorName(e.target.value)}
                    placeholder="مثلاً کارخانه لبنیات آمل"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#0F2942]"
                  />
                ) : (
                  <select
                    id="batch-vendor"
                    value={targetVendorId}
                    onChange={(e) => setTargetVendorId(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#0F2942]"
                  >
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({formatFaNumber(v.itemCount)} محصول)
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label htmlFor="batch-operator" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  ارسال برای انباردار
                </label>
                <select
                  id="batch-operator"
                  value={assignedToUserId}
                  onChange={(e) => setAssignedToUserId(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#0F2942]"
                >
                  <option value="all">همه انبارداران فعال ({formatFaNumber(operators.length)})</option>
                  {operators.map((op) => (
                    <option key={op.id} value={op.id}>
                      {op.displayName} ({op.username})
                    </option>
                  ))}
                </select>
                {operators.length === 0 && (
                  <p className="text-[11px] text-amber-800 mt-1">
                    هنوز حساب کاربری با نقش «انباردار» ایجاد نشده است؛ سوپر ادمین می‌تواند از تب «کاربران» انباردار اضافه کند.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="batch-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  عنوان ضایعات ارسالی
                </label>
                <input
                  id="batch-title"
                  type="text"
                  required
                  value={batchTitle}
                  onChange={(e) => setBatchTitle(e.target.value)}
                  placeholder="مثلاً ضایعات ارسالی آمل - نوبت صبح"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#0F2942]"
                />
              </div>

              {sourceMode === 'excel' && (
                <div>
                  <label htmlFor="import-mode" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    نحوه بروزرسانی موجودی کاردکس
                  </label>
                  <select
                    id="import-mode"
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as ImportMode)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#0F2942]"
                  >
                    <option value="replace">جایگزینی کامل لیست محصولات مقصد</option>
                    <option value="merge">بروزرسانی موجودی و افزودن محصولات جدید</option>
                  </select>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="batch-note" className="block text-xs font-semibold text-slate-700 mb-1.5">
                توضیحات یا دستور کار برای انباردار (اختیاری)
              </label>
              <textarea
                id="batch-note"
                rows={2}
                maxLength={400}
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder="مثلاً تا ساعت ۱۴ تعداد آسیب‌دیده و آسیب‌ندیده ثبت و ارسال شود."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#0F2942]"
              />
            </div>
          </section>

          {/* Step 2: Upload Excel Products & Stock */}
          <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  ۲. آپلود فایل اکسل محصولات و موجودی
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  ستون‌های فایل: کد محصول، نام محصول، موجودی، دسته محصول — تعداد آسیب‌دیده و آسیب‌ندیده توسط انباردار ثبت می‌شود.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit shrink-0">
                <button
                  type="button"
                  onClick={() => setSourceMode('excel')}
                  className={`min-h-[34px] px-3 rounded-md text-xs font-semibold whitespace-nowrap ${
                    sourceMode === 'excel'
                      ? 'bg-white text-[#0F2942] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  آپلود فایل اکسل
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('catalog')}
                  className={`min-h-[34px] px-3 rounded-md text-xs font-semibold whitespace-nowrap ${
                    sourceMode === 'catalog'
                      ? 'bg-white text-[#0F2942] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  موجودی فعلی کاردکس
                </button>
              </div>
            </div>

            {sourceMode === 'excel' ? (
              <div className="space-y-4">
                {!workbook ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      void handleFile(e.dataTransfer.files?.[0]);
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    className={`rounded-xl border-2 border-dashed p-8 text-center cursor-pointer transition-colors ${
                      isDragging
                        ? 'border-[#0F2942] bg-[#0F2942]/5'
                        : 'border-slate-300 bg-slate-50/60 hover:border-[#0F2942]/60 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="hidden"
                      onChange={(e) => void handleFile(e.target.files?.[0])}
                    />
                    <Upload className="w-8 h-8 text-[#0F2942] mx-auto mb-2.5" />
                    <div className="text-sm font-bold text-slate-900">
                      فایل اکسل محصولات و موجودی را اینجا بکشید یا انتخاب کنید
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      پشتیبانی از xlsx، xls و csv (حداکثر ۸ مگابایت و ۲٬۵۰۰ محصول). اعداد فارسی و انگلیسی خودکار تبدیل می‌شوند.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200 px-4 py-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileSpreadsheet className="w-5 h-5 text-[#0D7A5F] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 truncate" dir="ltr">
                            {workbook.fileName}
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            {formatFaNumber(activeSheetData?.rows.length ?? 0)} ردیف خوانده شد
                            {mappedResult && (
                              <>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span className="text-[#0D7A5F] font-semibold">
                                  {formatFaNumber(mappedResult.items.length)} محصول معتبر
                                </span>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span>جمع موجودی {formatFaNumber(mappedResult.totalStockSum)}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {workbook.sheetNames.length > 1 && (
                          <select
                            aria-label="انتخاب شیت اکسل"
                            value={activeSheet}
                            onChange={(e) => handleSheetChange(e.target.value)}
                            className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                          >
                            {workbook.sheetNames.map((name) => (
                              <option key={name} value={name}>
                                شیت: {name}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={clearWorkbook}
                          className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>حذف فایل</span>
                        </button>
                      </div>
                    </div>

                    {/* Smart Column Mapping (4 primary fields + collapsible optional fields) */}
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-700">
                          تطبیق ستون‌های فایل اکسل (تشخیص خودکار):
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowOptionalFields((prev) => !prev)}
                          className="text-xs font-medium text-[#0F2942] underline"
                        >
                          {showOptionalFields ? 'بستن ستون‌های تکمیلی' : 'ستون‌های تکمیلی اختیاری (بارکد، برند، واحد، قفسه)'}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {PRIMARY_IMPORT_FIELDS.map((field) => (
                          <div key={field.key}>
                            <label
                              htmlFor={`map-${field.key}`}
                              className="block text-xs text-slate-600 mb-1"
                            >
                              {field.label}
                              {field.required && <span className="text-red-600 ms-1">*</span>}
                            </label>
                            <select
                              id={`map-${field.key}`}
                              value={mapping[field.key]}
                              onChange={(e) => updateMapping(field.key, e.target.value)}
                              className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-[#0F2942]"
                            >
                              <option value="">
                                {field.required ? 'انتخاب ستون...' : '— پیش‌فرض (عمومی) —'}
                              </option>
                              {(activeSheetData?.headers ?? []).map((header) => (
                                <option key={header} value={header}>
                                  {header}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>

                      {showOptionalFields && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
                          {OPTIONAL_IMPORT_FIELDS.map((field) => (
                            <div key={field.key}>
                              <label
                                htmlFor={`map-${field.key}`}
                                className="block text-xs text-slate-600 mb-1"
                              >
                                {field.label}
                              </label>
                              <select
                                id={`map-${field.key}`}
                                value={mapping[field.key]}
                                onChange={(e) => updateMapping(field.key, e.target.value)}
                                className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-[#0F2942]"
                              >
                                <option value="">— استفاده نشود —</option>
                                {(activeSheetData?.headers ?? []).map((header) => (
                                  <option key={header} value={header}>
                                    {header}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Issues warning */}
                    {mappedResult && mappedResult.issues.length > 0 && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            <span>
                              {formatFaNumber(mappedResult.issues.length)} ردیف دارای خطا یا تکراری است و وارد نمی‌شود.
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowIssues((prev) => !prev)}
                            className="underline font-semibold whitespace-nowrap"
                          >
                            {showIssues ? 'بستن جزئیات' : 'مشاهده ردیف‌ها'}
                          </button>
                        </div>
                        {showIssues && (
                          <ul className="space-y-1 max-h-36 overflow-y-auto pt-1 border-t border-amber-200/70">
                            {mappedResult.issues.slice(0, 30).map((issue, idx) => (
                              <li key={`${issue.rowNumber}-${idx}`} className="tabular-nums">
                                {issue.rowNumber > 0 ? `ردیف ${formatFaNumber(issue.rowNumber)}: ` : ''}
                                {issue.reason}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    {/* Preview Table */}
                    {mappedResult && mappedResult.items.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-slate-700 tabular-nums">
                          پیش‌نمایش محصولات (نمایش {formatFaNumber(Math.min(8, mappedResult.items.length))} از {formatFaNumber(mappedResult.items.length)} ردیف)
                        </div>
                        <div className="rounded-xl border border-slate-200 overflow-x-auto">
                          <table className="w-full text-xs text-start">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="py-2.5 px-3 text-start font-semibold">کد محصول</th>
                                <th className="py-2.5 px-3 text-start font-semibold">نام محصول</th>
                                <th className="py-2.5 px-3 text-center font-semibold">موجودی</th>
                                <th className="py-2.5 px-3 text-start font-semibold">دسته محصول</th>
                                <th className="py-2.5 px-3 text-center font-semibold text-[#B45309]">تعداد آسیب دیده</th>
                                <th className="py-2.5 px-3 text-center font-semibold text-[#0D7A5F]">تعداد آسیب ندیده</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 tabular-nums">
                              {mappedResult.items.slice(0, 8).map((item) => (
                                <tr key={item.productCode}>
                                  <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{item.productCode}</td>
                                  <td className="py-2 px-3 font-medium text-slate-900 min-w-[200px]">{item.name}</td>
                                  <td className="py-2 px-3 text-center font-bold text-[#0F2942]">{formatFaNumber(item.totalStock)}</td>
                                  <td className="py-2 px-3 text-slate-600">{item.category}</td>
                                  <td className="py-2 px-3 text-center text-slate-400">توسط انباردار</td>
                                  <td className="py-2 px-3 text-center text-slate-400">توسط انباردار</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {parseError && (
                  <div className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{parseError}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs sm:text-sm text-slate-600">
                موجودی فعلی مقصد انتخاب‌شده ({targetVendorObj ? `${targetVendorObj.name} — ${formatFaNumber(targetVendorObj.itemCount)} محصول` : 'انتخاب نشده'}) مستقیماً به‌عنوان ضایعات ارسالی برای انباردار ارسال می‌شود.
              </div>
            )}

            {formError && (
              <div className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs sm:text-sm text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}
            {formSuccess && (
              <div className="flex items-center gap-2 rounded-xl bg-[#F4FAF8] border border-[#0D7A5F]/20 px-3.5 py-2.5 text-xs sm:text-sm text-[#0D7A5F]">
                <Check className="w-4 h-4 shrink-0" />
                <span>{formSuccess}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[46px] px-5 rounded-xl bg-[#0F2942] text-white text-sm font-semibold hover:bg-[#163B5E] disabled:opacity-50 inline-flex items-center gap-2"
              >
                <Send className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'در حال ارسال...'
                    : sourceMode === 'excel'
                      ? 'وارد کردن و ارسال برای انباردار'
                      : 'ارسال موجودی برای انباردار'}
                </span>
              </button>

              {sourceMode === 'excel' && mappedResult && mappedResult.items.length > 0 && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleImportOnly()}
                  className="min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-2"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>فقط ذخیره در کاردکس</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setAdminTab('tracking')}
                className="min-h-[46px] px-4 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100"
              >
                بازگشت به لیست
              </button>
            </div>
          </section>
        </form>
      )}

      {adminTab === 'tracking' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto max-w-full">
              {(
                [
                  { id: 'all', label: `همه (${formatFaNumber(stats.total)})` },
                  { id: 'pending', label: `در انتظار (${formatFaNumber(stats.pending)})` },
                  { id: 'received', label: `دریافت شده (${formatFaNumber(stats.received)})` },
                  { id: 'reviewed', label: `تایید شده (${formatFaNumber(stats.reviewed)})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAdminFilter(f.id)}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap ${
                    adminFilter === f.id
                      ? 'bg-white text-[#0F2942] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onRefreshBatches}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>بروزرسانی</span>
            </button>
          </div>

          {loadingBatches && batches.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
              در حال دریافت لیست بسته‌ها...
            </div>
          ) : filteredAdminBatches.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-3">
              <Inbox className="w-8 h-8 text-slate-400 mx-auto" />
              <h3 className="text-base font-bold text-slate-900">بسته‌ای یافت نشد</h3>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                برای شروع، روی «تعریف ضایعات ارسالی جدید» کلیک کنید، مقصد را انتخاب کرده و فایل اکسل محصولات را برای انباردار ارسال نمایید.
              </p>
              <button
                type="button"
                onClick={handleStartNewBatch}
                className="min-h-[42px] px-4 rounded-xl bg-[#0F2942] text-white text-xs font-semibold hover:bg-[#163B5E] inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>تعریف ضایعات ارسالی جدید</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredAdminBatches.map((batch) => {
                const meta = STATUS_META[batch.status];
                const isOpen = expandedBatchId === batch.id;
                const resultMap = new Map(batch.resultItems.map((it) => [it.productCode, it]));

                return (
                  <article
                    key={batch.id}
                    className="rounded-2xl bg-white border border-slate-200 overflow-hidden"
                  >
                    <div className="w-full p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setExpandedBatchId(isOpen ? null : batch.id)}
                        className="flex-1 min-w-0 text-start flex items-start justify-between gap-4 hover:opacity-85 transition-opacity"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm sm:text-base font-bold text-slate-900">
                            {batch.title}
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="font-mono text-[#0F2942]">{batch.batchCode}</span>
                            <span aria-hidden="true">·</span>
                            <span>{batch.vendorName}</span>
                            <span aria-hidden="true">·</span>
                            <span>گیرنده: {batch.assignedToName}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatFaDateTime(batch.createdAt)}</span>
                            <span aria-hidden="true">·</span>
                            <span className={meta.className}>{meta.label}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0 tabular-nums">
                          <div className="text-end text-xs">
                            <div className="font-bold text-slate-900">
                              {batch.submittedAt
                                ? `دریافتی: ${formatFaNumber(batch.totalSent)}`
                                : `${formatFaNumber(batch.itemCount)} محصول`}
                            </div>
                            {batch.submittedAt ? (
                              <div className="text-slate-500 mt-0.5">
                                <span className="text-[#B45309]">آسیب‌دیده {formatFaNumber(batch.totalDamaged)}</span>
                                <span className="mx-1" aria-hidden="true">·</span>
                                <span className="text-[#0D7A5F]">سالم {formatFaNumber(batch.totalUndamaged)}</span>
                              </div>
                            ) : (
                              <div className="text-slate-500 mt-0.5">
                                موجودی {formatFaNumber(batch.totalStockUnits)}
                              </div>
                            )}
                          </div>
                          {isOpen ? (
                            <ChevronUp className="w-5 h-5 text-slate-400" />
                          ) : (
                            <ChevronDown className="w-5 h-5 text-slate-400" />
                          )}
                        </div>
                      </button>

                      {(batch.status === 'submitted' || batch.status === 'reviewed') && (
                        <button
                          type="button"
                          onClick={() => exportBatchResultExcel(batch)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-[#0D7A5F] text-white text-xs font-semibold hover:bg-[#0B664F] inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>خروجی اکسل</span>
                        </button>
                      )}
                    </div>

                    {isOpen && (
                      <div className="border-t border-slate-100 p-4 sm:p-5 space-y-4 bg-slate-50/50">
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
                          <span>فایل مبدأ: <strong className="text-slate-900" dir="ltr">{batch.sourceFileName}</strong></span>
                          {batch.submittedByName && (
                            <span>ثبت‌کننده: <strong className="text-slate-900">{batch.submittedByName}</strong></span>
                          )}
                          {batch.submittedAt && (
                            <span>زمان دریافت: <strong className="text-slate-900">{formatFaDateTime(batch.submittedAt)}</strong></span>
                          )}
                          {batch.dispatchTrackingCode && (
                            <span>کد پیگیری حواله: <strong className="font-mono text-[#0F2942]">{batch.dispatchTrackingCode}</strong></span>
                          )}
                          {batch.adminNote && (
                            <span>دستور کار: <strong className="text-slate-900">{batch.adminNote}</strong></span>
                          )}
                          {batch.resultNote && (
                            <span>یادداشت انباردار: <strong className="text-slate-900">{batch.resultNote}</strong></span>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => exportBatchResultExcel(batch)}
                            className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>دانلود اکسل گزارش (.xlsx)</span>
                          </button>

                          {deleteConfirmId === batch.id ? (
                            <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg px-3 py-1.5 text-xs">
                              <span className="text-red-800 font-medium">حذف شود؟</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteConfirmId(null);
                                  void onDeleteBatch(batch.id);
                                }}
                                className="px-2.5 py-1 rounded bg-red-600 text-white font-semibold"
                              >
                                بله
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteConfirmId(null)}
                                className="px-2 py-1 text-slate-700"
                              >
                                خیر
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(batch.id)}
                              className="min-h-[40px] px-3 rounded-lg border border-red-200 bg-white text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1.5"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          )}
                        </div>

                        {/* Admin review panel when data has been received */}
                        {batch.status === 'submitted' && (
                          <div className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-3">
                            <div className="text-xs font-bold text-slate-900">
                              بررسی و تعیین وضعیت دیتای دریافتی
                            </div>
                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                type="text"
                                value={reviewDrafts[batch.id] ?? ''}
                                onChange={(e) =>
                                  setReviewDrafts((prev) => ({ ...prev, [batch.id]: e.target.value }))
                                }
                                placeholder="یادداشت بررسی یا دلیل بازگشت برای اصلاح (اختیاری)"
                                className="flex-1 min-h-[40px] px-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-[#0F2942]"
                              />
                              <button
                                type="button"
                                disabled={reviewingId === batch.id}
                                onClick={() => void handleReview(batch.id, 'reviewed')}
                                className="min-h-[40px] px-4 rounded-lg bg-[#0D7A5F] text-white text-xs font-semibold hover:bg-[#0B664F] disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>تایید نهایی دریافت</span>
                              </button>
                              <button
                                type="button"
                                disabled={reviewingId === batch.id}
                                onClick={() => void handleReview(batch.id, 'revision_requested')}
                                className="min-h-[40px] px-4 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>بازگشت برای اصلاح</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Detailed comparison table */}
                        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                          <table className="w-full text-xs text-start">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="py-2.5 px-3 text-start font-semibold">کد محصول</th>
                                <th className="py-2.5 px-3 text-start font-semibold">نام محصول</th>
                                <th className="py-2.5 px-3 text-center font-semibold">موجودی</th>
                                <th className="py-2.5 px-3 text-start font-semibold">دسته محصول</th>
                                <th className="py-2.5 px-3 text-center font-semibold text-[#B45309]">تعداد آسیب دیده</th>
                                <th className="py-2.5 px-3 text-center font-semibold text-[#0D7A5F]">تعداد آسیب ندیده</th>
                                <th className="py-2.5 px-3 text-end font-semibold">جمع ارسالی</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 tabular-nums">
                              {(batch.resultItems.length > 0 ? batch.items.slice(0, 120) : batch.items.slice(0, 50)).map((item) => {
                                const res = resultMap.get(item.productCode);
                                return (
                                  <tr key={item.productCode}>
                                    <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{item.productCode}</td>
                                    <td className="py-2 px-3 font-medium text-slate-900 min-w-[200px]">{item.name}</td>
                                    <td className="py-2 px-3 text-center text-slate-600">{formatFaNumber(item.totalStock)}</td>
                                    <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{item.category}</td>
                                    <td className="py-2 px-3 text-center font-semibold text-[#B45309]">
                                      {res ? formatFaNumber(res.damaged) : '—'}
                                    </td>
                                    <td className="py-2 px-3 text-center font-semibold text-[#0D7A5F]">
                                      {res ? formatFaNumber(res.undamaged) : '—'}
                                    </td>
                                    <td className="py-2 px-3 text-end font-bold text-[#0F2942]">
                                      {res ? formatFaNumber(res.totalSent) : '—'}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                          {batch.items.length > 120 && (
                            <div className="px-3 py-2 text-[11px] text-slate-500 border-t border-slate-100 bg-slate-50">
                              برای مشاهده همه {formatFaNumber(batch.items.length)} ردیف، فایل اکسل گزارش را دانلود کنید.
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
