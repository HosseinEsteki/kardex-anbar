import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardList,
  History,
  ScanSearch,
  Send,
  Settings,
  WifiOff,
} from 'lucide-react';
import { BarcodeScannerModal } from './components/BarcodeScannerModal.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { ItemEntrySheet } from './components/ItemEntrySheet.tsx';
import { KardexListView } from './components/KardexListView.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { QuickEntryView } from './components/QuickEntryView.tsx';
import { ReviewSubmitModal } from './components/ReviewSubmitModal.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { useOnlineStatus } from './hooks/useOnlineStatus.ts';
import type {
  ActiveTab,
  ApiSettings,
  DispatchRecord,
  DraftMap,
  ListFilter,
  ListSort,
  Vendor,
  WasteBasketResponse,
  WasteItem,
} from './types.ts';
import { formatFaDate, formatFaNumber, parseDraftEntry } from './utils/format.ts';

const DRAFT_KEY_PREFIX = 'solico_waste_draft_v1_';
const CATALOG_CACHE_PREFIX = 'solico_waste_catalog_v1_';

function loadJsonStorage<T>(key: string, fallback: T, isValid?: (val: unknown) => val is T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (isValid && !isValid(parsed)) return fallback;
    return parsed as T;
  } catch {
    return fallback;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidDraftMap(value: unknown): value is DraftMap {
  if (!isPlainObject(value)) return false;
  return Object.values(value).every(
    (entry) =>
      isPlainObject(entry) &&
      typeof entry.damaged === 'string' &&
      typeof entry.undamaged === 'string' &&
      typeof entry.updatedAt === 'number',
  );
}

function isValidVendorArray(value: unknown): value is Vendor[] {
  return Array.isArray(value) && value.every((v) => isPlainObject(v) && typeof v.id === 'string' && typeof v.name === 'string');
}

function isValidWasteItemArray(value: unknown): value is WasteItem[] {
  return (
    Array.isArray(value) &&
    value.every((it) => isPlainObject(it) && typeof it.productCode === 'string' && typeof it.totalStock === 'number')
  );
}

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 15_000): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

function saveJsonStorage<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota exceeded or disabled
  }
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [activeTab, setActiveTab] = useState<ActiveTab>('quick');

  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [selectedVendorId, setSelectedVendorId] = useState<string>('amol-dairy');
  const [items, setItems] = useState<WasteItem[]>([]);
  const [basketDate, setBasketDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [loadingBasket, setLoadingBasket] = useState<boolean>(true);
  const [basketError, setBasketError] = useState<string | null>(null);

  const [draftsByVendor, setDraftsByVendor] = useState<Record<string, DraftMap>>({});

  // Quick Entry / List state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [listFilter, setListFilter] = useState<ListFilter>('all');
  const [listSort, setListSort] = useState<ListSort>('category');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Modals / Sheets
  const [activeItem, setActiveItem] = useState<WasteItem | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);

  // Submit state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<DispatchRecord | null>(null);

  // History & Settings
  const [dispatches, setDispatches] = useState<DispatchRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [settings, setSettings] = useState<ApiSettings>({
    mode: 'internal',
    baseUrl: 'https://kardex-api.solico.example/v1',
    basketEndpoint: '/waste-basket/{vendorId}',
    submitEndpoint: '/waste-basket/{vendorId}/submit',
    timeoutMs: 12000,
    defaultOperator: 'اپراتور انبار ضایعات',
  });

  // Toast
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const basketAbortRef = useRef<AbortController | null>(null);
  const basketSeqRef = useRef<number>(0);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const currentDrafts = draftsByVendor[selectedVendorId] ?? {};

  const selectedVendor = useMemo(
    () => vendors.find((v) => v.id === selectedVendorId),
    [vendors, selectedVendorId],
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) set.add(item.category);
    return Array.from(set);
  }, [items]);

  const draftStats = useMemo(() => {
    let filledCount = 0;
    let errorCount = 0;
    for (const item of items) {
      const parsed = parseDraftEntry(currentDrafts[item.productCode], item.totalStock);
      if (parsed.isExceeded || parsed.isInvalidNumber) errorCount++;
      if (parsed.hasInput && parsed.total > 0) filledCount++;
    }
    return { filledCount, errorCount };
  }, [items, currentDrafts]);

  const fetchVendors = useCallback(async () => {
    try {
      const res = await fetchWithTimeout('/api/vendors');
      if (!res.ok) throw new Error('دریافت لیست کارخانه‌ها ناموفق بود.');
      const data = (await res.json()) as { vendors: Vendor[]; date: string };
      setVendors(data.vendors);
      saveJsonStorage('solico_vendors_cache_v1', data.vendors);
      if (data.date) setBasketDate(data.date);
    } catch {
      const cached = loadJsonStorage<Vendor[]>('solico_vendors_cache_v1', [], isValidVendorArray);
      if (cached.length > 0) setVendors(cached);
    }
  }, []);

  const fetchBasket = useCallback(
    async (vendorId: string, notify = false) => {
      basketAbortRef.current?.abort();
      const controller = new AbortController();
      basketAbortRef.current = controller;
      const reqSeq = ++basketSeqRef.current;

      setLoadingBasket(true);
      setBasketError(null);
      try {
        const res = await fetchWithTimeout(`/api/waste-basket/${encodeURIComponent(vendorId)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('خطا در دریافت لیست ضایعات از API کاردکس.');
        const data = (await res.json()) as WasteBasketResponse;
        if (reqSeq !== basketSeqRef.current) return;
        setItems(data.items);
        setBasketDate(data.date);
        setVendors((prev) =>
          prev.length === 0 ? [data.vendor] : prev.map((v) => (v.id === data.vendor.id ? data.vendor : v)),
        );
        saveJsonStorage(`${CATALOG_CACHE_PREFIX}${vendorId}`, data.items);
        if (notify) showToast(`سبد ${data.vendor.shortName} با ${formatFaNumber(data.items.length)} کالا به‌روز شد.`);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (reqSeq !== basketSeqRef.current) return;
        const cached = loadJsonStorage<WasteItem[]>(`${CATALOG_CACHE_PREFIX}${vendorId}`, [], isValidWasteItemArray);
        if (cached.length > 0) {
          setItems(cached);
          setBasketError('اتصال به سرور برقرار نشد؛ نسخه ذخیره‌شده روی گوشی نمایش داده می‌شود.');
        } else {
          setBasketError(err instanceof Error ? err.message : 'خطا در ارتباط با API');
        }
      } finally {
        if (reqSeq === basketSeqRef.current) setLoadingBasket(false);
      }
    },
    [showToast],
  );

  const fetchHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await fetchWithTimeout('/api/dispatches');
      if (!res.ok) return;
      const data = (await res.json()) as { dispatches: DispatchRecord[] };
      setDispatches(data.dispatches);
    } catch {
      // Ignore transient network errors
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await fetchWithTimeout('/api/settings');
      if (!res.ok) return;
      const data = (await res.json()) as { settings: ApiSettings };
      setSettings(data.settings);
    } catch {
      // Keep default settings
    }
  }, []);

  // Load initial data
  useEffect(() => {
    void fetchVendors();
    void fetchHistory();
    void fetchSettings();
    return () => {
      basketAbortRef.current?.abort();
    };
  }, [fetchVendors, fetchHistory, fetchSettings]);

  // Load vendor basket and persisted local draft when vendor changes
  useEffect(() => {
    const savedDraft = loadJsonStorage<DraftMap>(`${DRAFT_KEY_PREFIX}${selectedVendorId}`, {}, isValidDraftMap);
    setDraftsByVendor((prev) => ({
      ...prev,
      [selectedVendorId]: prev[selectedVendorId] ?? savedDraft,
    }));
    setSelectedCategory('all');
    setSearchQuery('');
    setListFilter('all');
    void fetchBasket(selectedVendorId);
  }, [selectedVendorId, fetchBasket]);

  const updateDraft = useCallback(
    (productCode: string, damaged: string, undamaged: string) => {
      setDraftsByVendor((prev) => {
        const vendorDraft = { ...(prev[selectedVendorId] ?? {}) };
        if (damaged === '' && undamaged === '') {
          delete vendorDraft[productCode];
        } else {
          vendorDraft[productCode] = {
            damaged,
            undamaged,
            updatedAt: Date.now(),
          };
        }
        saveJsonStorage(`${DRAFT_KEY_PREFIX}${selectedVendorId}`, vendorDraft);
        return { ...prev, [selectedVendorId]: vendorDraft };
      });
    },
    [selectedVendorId],
  );

  const handleInlineChange = useCallback(
    (productCode: string, field: 'damaged' | 'undamaged', value: string) => {
      setDraftsByVendor((prev) => {
        const vendorDraft = { ...(prev[selectedVendorId] ?? {}) };
        const existing = vendorDraft[productCode] ?? { damaged: '', undamaged: '', updatedAt: 0 };
        const nextDamaged = field === 'damaged' ? value : existing.damaged;
        const nextUndamaged = field === 'undamaged' ? value : existing.undamaged;

        if (nextDamaged === '' && nextUndamaged === '') {
          delete vendorDraft[productCode];
        } else {
          vendorDraft[productCode] = {
            damaged: nextDamaged,
            undamaged: nextUndamaged,
            updatedAt: Date.now(),
          };
        }
        saveJsonStorage(`${DRAFT_KEY_PREFIX}${selectedVendorId}`, vendorDraft);
        return { ...prev, [selectedVendorId]: vendorDraft };
      });
    },
    [selectedVendorId],
  );

  const handleSaveSheet = useCallback(
    (productCode: string, damaged: string, undamaged: string, focusNext: boolean) => {
      updateDraft(productCode, damaged, undamaged);
      setActiveItem(null);
      if (damaged !== '' || undamaged !== '') {
        showToast('مقدار کالا در پیش‌نویس ثبت شد.');
      }
      if (focusNext) {
        setActiveTab('quick');
        setSearchQuery('');
        window.setTimeout(() => {
          searchInputRef.current?.focus();
        }, 120);
      }
    },
    [updateDraft, showToast],
  );

  const handleClearItem = useCallback(
    (productCode: string) => {
      updateDraft(productCode, '', '');
      showToast('مقدار کالا پاک شد.');
    },
    [updateDraft, showToast],
  );

  const handleClearCurrentDraft = useCallback(() => {
    setDraftsByVendor((prev) => ({ ...prev, [selectedVendorId]: {} }));
    saveJsonStorage(`${DRAFT_KEY_PREFIX}${selectedVendorId}`, {});
    showToast('پیش‌نویس کارخانه فعلی پاک شد.');
  }, [selectedVendorId, showToast]);

  const handleJumpToErrors = useCallback(() => {
    setActiveTab('list');
    setListFilter('error');
    setSelectedCategory('all');
  }, []);

  const handleOpenReview = useCallback(() => {
    setSubmitError(null);
    setReceipt(null);
    setReviewOpen(true);
  }, []);

  const handleSubmitDispatch = useCallback(
    async (meta: {
      driverName: string;
      vehiclePlate: string;
      operatorName: string;
      note: string;
    }) => {
      setSubmitting(true);
      setSubmitError(null);

      const payloadItems = items
        .map((item) => {
          const parsed = parseDraftEntry(currentDrafts[item.productCode], item.totalStock);
          if (!parsed.hasInput || parsed.total === 0) return null;
          return {
            productCode: item.productCode,
            damaged: parsed.damaged,
            undamaged: parsed.undamaged,
          };
        })
        .filter((x): x is { productCode: string; damaged: number; undamaged: number } => Boolean(x));

      try {
        const res = await fetchWithTimeout(`/api/waste-basket/${encodeURIComponent(selectedVendorId)}/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: payloadItems,
            ...meta,
          }),
        });
        const data = (await res.json()) as {
          error?: string;
          validationErrors?: { productCode: string; name: string; reason: string }[];
          dispatch?: DispatchRecord;
          updatedVendor?: Vendor;
        };

        if (!res.ok || !data.dispatch) {
          const detail = data.validationErrors?.[0]?.reason;
          setSubmitError(detail ? `${data.error ?? 'خطا در تایید نهایی'}: ${detail}` : data.error ?? 'ارسال ناموفق بود.');
          return;
        }

        setReceipt(data.dispatch);
        setDispatches((prev) => [data.dispatch!, ...prev]);
        // Clear draft for this vendor now that batch is accepted
        setDraftsByVendor((prev) => ({ ...prev, [selectedVendorId]: {} }));
        saveJsonStorage(`${DRAFT_KEY_PREFIX}${selectedVendorId}`, {});
        // Refresh Kardex stock from server
        await fetchBasket(selectedVendorId, false);
        showToast(`حواله ${data.dispatch.trackingCode} با موفقیت ارسال شد.`);
      } catch {
        setSubmitError('ارتباط با سرور API برقرار نشد. پیش‌نویس شما همچنان محفوظ است.');
      } finally {
        setSubmitting(false);
      }
    },
    [items, currentDrafts, selectedVendorId, fetchBasket, showToast],
  );

  const handleSaveSettings = useCallback(async (next: ApiSettings) => {
    const res = await fetchWithTimeout('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    const data = (await res.json()) as { settings?: ApiSettings; error?: string };
    if (!res.ok || !data.settings) {
      throw new Error(data.error ?? 'خطا در ذخیره تنظیمات');
    }
    setSettings(data.settings);
  }, []);

  const handleResetCatalogStock = useCallback(async () => {
    const res = await fetchWithTimeout('/api/catalog/reset', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { vendors: Vendor[] };
      setVendors(data.vendors);
      await fetchBasket(selectedVendorId, false);
      showToast('موجودی انبار به حالت اولیه بازگشت.');
    }
  }, [selectedVendorId, fetchBasket, showToast]);

  const navItems: { id: ActiveTab; label: string; icon: typeof ScanSearch }[] = [
    { id: 'quick', label: 'ثبت سریع', icon: ScanSearch },
    { id: 'list', label: 'لیست کامل', icon: ClipboardList },
    { id: 'history', label: 'تاریخچه', icon: History },
    { id: 'settings', label: 'تنظیمات', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#F4F6F8] text-slate-900 flex flex-col">
      {/* Top Bar Contract: Brand — Nav Links — 1 Primary Action */}
      <header className="sticky top-0 z-30 h-14 sm:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 md:gap-8">
        <button
          type="button"
          onClick={() => setActiveTab('quick')}
          className="text-base sm:text-lg font-bold tracking-tight text-[#0F2942] whitespace-nowrap shrink-0"
        >
          کاردکس ضایعات سولیکو
        </button>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium" aria-label="ناوبری اصلی">
          {navItems.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                activeTab === id
                  ? 'border-[#0F2942] text-[#0F2942] font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="hidden lg:block">
            <PWAInstallButton />
          </div>
          <button
            type="button"
            onClick={handleOpenReview}
            className="min-h-[40px] px-3.5 sm:px-4 rounded-xl bg-[#0F2942] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[#163B5E] active:scale-[0.98] transition whitespace-nowrap shrink-0 tabular-nums"
          >
            <Send className="w-3.5 h-3.5" />
            <span>
              تایید و ارسال
              {draftStats.filledCount > 0 ? ` (${formatFaNumber(draftStats.filledCount)})` : ''}
            </span>
          </button>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-10 space-y-4">
        {/* Quiet context heading */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs sm:text-sm text-slate-500">
            <span>سبد روزانه: {formatFaDate(basketDate)}</span>
            {selectedVendor && (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span className="text-slate-700 font-medium">{selectedVendor.shortName}</span>
              </>
            )}
          </div>
          <div className="lg:hidden">
            <PWAInstallButton />
          </div>
        </div>

        {!isOnline && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 flex items-center gap-2 text-xs sm:text-sm text-amber-900">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>حالت آفلاین: مقادیر روی گوشی ذخیره می‌شوند و پس از اتصال اینترنت قابل ارسال به API هستند.</span>
          </div>
        )}

        {basketError && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs sm:text-sm text-amber-900">
            {basketError}
          </div>
        )}

        {activeTab === 'quick' && (
          <QuickEntryView
            vendors={vendors}
            selectedVendorId={selectedVendorId}
            onSelectVendor={setSelectedVendorId}
            items={items}
            drafts={currentDrafts}
            categories={categories}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            searchInputRef={searchInputRef}
            loading={loadingBasket}
            onRefresh={() => void fetchBasket(selectedVendorId, true)}
            onOpenScanner={() => setScannerOpen(true)}
            onSelectItem={setActiveItem}
            onOpenReview={handleOpenReview}
            onJumpToErrors={handleJumpToErrors}
          />
        )}

        {activeTab === 'list' && (
          <KardexListView
            items={items}
            drafts={currentDrafts}
            categories={categories}
            filter={listFilter}
            onFilterChange={setListFilter}
            sort={listSort}
            onSortChange={setListSort}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            onInlineChange={handleInlineChange}
            onOpenSheet={setActiveItem}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView dispatches={dispatches} loading={loadingHistory} />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            onSaveSettings={handleSaveSettings}
            onClearCurrentDraft={handleClearCurrentDraft}
            onResetCatalogStock={handleResetCatalogStock}
            draftFilledCount={draftStats.filledCount}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (Android Thumb Zone) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
        aria-label="منوی پایین"
      >
        <div className="grid grid-cols-4 h-16 items-center">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
                  active ? 'text-[#0F2942]' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 1.9} />
                <span className={`text-[11px] leading-none whitespace-nowrap ${active ? 'font-bold' : 'font-medium'}`}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Non-blocking Toast */}
      {toast && (
        <div className="fixed bottom-20 md:bottom-6 inset-x-0 z-50 flex justify-center px-4 pointer-events-none">
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs sm:text-sm font-medium shadow-lg whitespace-nowrap"
          >
            {toast}
          </div>
        </div>
      )}

      {/* Modals & Bottom Sheets */}
      <ItemEntrySheet
        item={activeItem}
        entry={activeItem ? currentDrafts[activeItem.productCode] : undefined}
        onClose={() => setActiveItem(null)}
        onSave={handleSaveSheet}
        onClear={handleClearItem}
      />

      <BarcodeScannerModal
        open={scannerOpen}
        items={items}
        onClose={() => setScannerOpen(false)}
        onDetected={(detectedItem) => {
          setScannerOpen(false);
          setActiveItem(detectedItem);
        }}
      />

      <ReviewSubmitModal
        open={reviewOpen}
        vendor={selectedVendor}
        items={items}
        drafts={currentDrafts}
        defaultOperator={settings.defaultOperator}
        isOnline={isOnline}
        submitting={submitting}
        submitError={submitError}
        receipt={receipt}
        onClose={() => setReviewOpen(false)}
        onSubmit={(meta) => void handleSubmitDispatch(meta)}
        onJumpToErrors={handleJumpToErrors}
        onEditItem={(item) => setActiveItem(item)}
      />
    </div>
  );
}
