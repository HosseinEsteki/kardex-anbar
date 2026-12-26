import { useMemo } from 'react';
import {
  AlertTriangle,
  Camera,
  ChevronLeft,
  Clock,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { DraftMap, Vendor, WasteItem } from '../types.ts';
import {
  buildSearchIndex,
  formatFaNumber,
  normalizeSearchText,
  parseDraftEntry,
  scoreSearchMatch,
} from '../utils/format.ts';

interface QuickEntryViewProps {
  vendors: Vendor[];
  selectedVendorId: string;
  onSelectVendor: (vendorId: string) => void;
  items: WasteItem[];
  drafts: DraftMap;
  categories: string[];
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  selectedCategory: string;
  onSelectCategory: (cat: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  loading: boolean;
  onRefresh: () => void;
  onOpenScanner: () => void;
  onSelectItem: (item: WasteItem) => void;
  onOpenReview: () => void;
  onJumpToErrors: () => void;
}

export function QuickEntryView({
  vendors,
  selectedVendorId,
  onSelectVendor,
  items,
  drafts,
  categories,
  searchQuery,
  onSearchQueryChange,
  selectedCategory,
  onSelectCategory,
  searchInputRef,
  loading,
  onRefresh,
  onOpenScanner,
  onSelectItem,
  onOpenReview,
  onJumpToErrors,
}: QuickEntryViewProps) {
  const searchIndex = useMemo(() => buildSearchIndex(items), [items]);

  const stats = useMemo(() => {
    let filledCount = 0;
    let totalDamaged = 0;
    let totalUndamaged = 0;
    let errorCount = 0;

    for (const item of items) {
      const parsed = parseDraftEntry(drafts[item.productCode], item.totalStock);
      if (parsed.isExceeded || parsed.isInvalidNumber) errorCount++;
      if (parsed.hasInput && parsed.total > 0) {
        filledCount++;
        totalDamaged += parsed.damaged;
        totalUndamaged += parsed.undamaged;
      }
    }
    return { filledCount, totalDamaged, totalUndamaged, errorCount };
  }, [items, drafts]);

  const filteredMatches = useMemo(() => {
    const normalized = normalizeSearchText(searchQuery);
    const tokens = normalized ? normalized.split(' ').filter(Boolean) : [];

    const matches = searchIndex
      .filter((indexed) => selectedCategory === 'all' || indexed.item.category === selectedCategory)
      .map((indexed) => ({
        item: indexed.item,
        score: scoreSearchMatch(indexed, normalized, tokens),
      }))
      .filter((entry) => entry.score > 0);

    matches.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.item.productCode.localeCompare(b.item.productCode);
    });

    return matches.slice(0, normalized ? 30 : 24).map((m) => m.item);
  }, [searchIndex, searchQuery, selectedCategory]);

  const recentItems = useMemo(() => {
    const itemMap = new Map(items.map((it) => [it.productCode, it]));
    return Object.entries(drafts)
      .filter(([, draft]) => draft.damaged !== '' || draft.undamaged !== '')
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, 6)
      .map(([code]) => itemMap.get(code))
      .filter((it): it is WasteItem => Boolean(it));
  }, [items, drafts]);

  const isSearching = searchQuery.trim().length > 0;

  return (
    <div className="space-y-5">
      {/* Vendor selector strip + refresh */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 flex-1 min-w-0">
            <label htmlFor="vendor-select" className="text-sm font-semibold text-slate-700 whitespace-nowrap shrink-0">
              کارخانه مقصد ارسال
            </label>
            <select
              id="vendor-select"
              value={selectedVendorId}
              onChange={(e) => onSelectVendor(e.target.value)}
              className="w-full sm:max-w-sm min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            >
              {vendors.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {vendor.name} ({formatFaNumber(vendor.itemCount)} قلم)
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>به‌روزرسانی از کاردکس</span>
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={onOpenReview}
            className="text-start rounded-xl bg-slate-50 hover:bg-slate-100 px-3.5 py-3 transition-colors"
          >
            <div className="text-xs text-slate-500">اقلام ثبت‌شده</div>
            <div className="mt-1 text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
              {formatFaNumber(stats.filledCount)}
              <span className="text-xs font-medium text-slate-500 ms-1">
                از {formatFaNumber(items.length)}
              </span>
            </div>
          </button>

          <div className="rounded-xl bg-[#F4FAF8] px-3.5 py-3">
            <div className="text-xs text-[#0D7A5F]">جمع آسیب ندیده</div>
            <div className="mt-1 text-lg sm:text-xl font-bold text-[#0D7A5F] tabular-nums">
              {formatFaNumber(stats.totalUndamaged)}
            </div>
          </div>

          <div className="rounded-xl bg-[#FFF9F0] px-3.5 py-3">
            <div className="text-xs text-[#B45309]">جمع آسیب دیده</div>
            <div className="mt-1 text-lg sm:text-xl font-bold text-[#B45309] tabular-nums">
              {formatFaNumber(stats.totalDamaged)}
            </div>
          </div>

          {stats.errorCount > 0 ? (
            <button
              type="button"
              onClick={onJumpToErrors}
              className="text-start rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 px-3.5 py-3 transition-colors"
            >
              <div className="text-xs text-red-700 inline-flex items-center gap-1 font-medium">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>خطای بیش از موجودی</span>
              </div>
              <div className="mt-1 text-lg sm:text-xl font-bold text-red-800 tabular-nums">
                {formatFaNumber(stats.errorCount)} کالا
              </div>
            </button>
          ) : (
            <div className="rounded-xl bg-slate-50 px-3.5 py-3">
              <div className="text-xs text-slate-500">جمع کل ارسالی</div>
              <div className="mt-1 text-lg sm:text-xl font-bold text-[#0F2942] tabular-nums">
                {formatFaNumber(stats.totalDamaged + stats.totalUndamaged)}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Primary physical-first lookup bar */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-slate-900">ثبت سریع جنس به جنس</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            نام کالا روی بسته، کد محصول یا بارکد را جستجو یا اسکن کنید و بلافاصله مقدار آسیب دیده و آسیب ندیده را ثبت کنید.
          </p>
        </div>

        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-5 h-5 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="جستجو: مثلاً ماست همزده ۱۵۰، شیر کاکائو، 101005..."
              className="w-full min-h-[50px] ps-11 pe-11 rounded-xl border border-slate-300 bg-white text-sm sm:text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  onSearchQueryChange('');
                  searchInputRef.current?.focus();
                }}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 absolute end-1.5 top-1/2 -translate-y-1/2"
                aria-label="پاک کردن جستجو"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenScanner}
            className="min-h-[50px] px-4 sm:px-5 rounded-xl bg-[#0F2942] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#163B5E] active:scale-[0.98] transition whitespace-nowrap shrink-0"
          >
            <Camera className="w-5 h-5" />
            <span className="hidden sm:inline">اسکن بارکد</span>
          </button>
        </div>

        {/* Interactive Category Filter Scroller */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => onSelectCategory('all')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              selectedCategory === 'all'
                ? 'bg-[#0F2942] text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            همه گروه‌ها ({formatFaNumber(items.length)})
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => onSelectCategory(cat)}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                selectedCategory === cat
                  ? 'bg-[#0F2942] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </section>

      {/* Recently entered items (shown when not actively typing search) */}
      {!isSearching && recentItems.length > 0 && (
        <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-bold text-slate-900">آخرین اقلام ثبت‌شده</h3>
          </div>
          <div className="divide-y divide-slate-100">
            {recentItems.map((item) => {
              const parsed = parseDraftEntry(drafts[item.productCode], item.totalStock);
              return (
                <button
                  key={item.productCode}
                  type="button"
                  onClick={() => onSelectItem(item)}
                  className="w-full min-h-[60px] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-start hover:bg-slate-50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{item.name}</div>
                    <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      <span className="font-mono text-slate-600">{item.productCode}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>موجودی {formatFaNumber(item.totalStock)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 tabular-nums text-xs font-semibold">
                    {parsed.isExceeded ? (
                      <span className="text-red-700 inline-flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        +{formatFaNumber(parsed.exceededBy)} مازاد
                      </span>
                    ) : (
                      <div className="flex items-center gap-2.5">
                        <span className="text-[#0D7A5F]">سالم: {formatFaNumber(parsed.undamaged)}</span>
                        <span className="text-slate-300" aria-hidden="true">|</span>
                        <span className="text-[#B45309]">آسیب: {formatFaNumber(parsed.damaged)}</span>
                      </div>
                    )}
                    <ChevronLeft className="w-4 h-4 text-slate-400" />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Search results / quick aisle list */}
      <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">
            {isSearching
              ? `نتایج جستجو (${formatFaNumber(filteredMatches.length)} کالا)`
              : selectedCategory === 'all'
                ? 'کالاهای آماده ثبت (لمس برای ورود سریع)'
                : `گروه ${selectedCategory}`}
          </h3>
          <span className="text-xs text-slate-500 whitespace-nowrap">
            کلیک روی کالا برای ورود تعداد
          </span>
        </div>

        {loading && items.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            در حال دریافت لیست ضایعات از API کاردکس...
          </div>
        ) : filteredMatches.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">
              کالایی مطابق با «{searchQuery}» در این کارخانه پیدا نشد.
            </p>
            <button
              type="button"
              onClick={() => {
                onSearchQueryChange('');
                onSelectCategory('all');
              }}
              className="min-h-[40px] px-4 rounded-lg text-xs font-semibold text-[#0F2942] bg-slate-100 hover:bg-slate-200 transition-colors"
            >
              نمایش همه کالاها
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-px md:bg-slate-100 divide-slate-100">
            {filteredMatches.map((item) => {
              const parsed = parseDraftEntry(drafts[item.productCode], item.totalStock);
              return (
                <button
                  key={item.productCode}
                  type="button"
                  onClick={() => onSelectItem(item)}
                  className={`w-full min-h-[72px] px-4 sm:px-5 py-3.5 bg-white hover:bg-slate-50 text-start flex items-center justify-between gap-3 transition-colors ${
                    parsed.isExceeded ? 'bg-red-50/60 hover:bg-red-50' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 leading-snug line-clamp-2">
                      {item.name}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 tabular-nums">
                      <span className="font-mono text-slate-600">{item.productCode}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{item.shelfZone}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="text-slate-700 font-medium">
                        موجودی {formatFaNumber(item.totalStock)} {item.unit}
                      </span>
                    </div>
                  </div>

                  <div className="shrink-0 flex items-center gap-2">
                    {parsed.isExceeded ? (
                      <div className="text-end text-xs font-bold text-red-700 tabular-nums">
                        <div className="inline-flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>خطای موجودی</span>
                        </div>
                        <div className="text-[11px] font-medium">
                          +{formatFaNumber(parsed.exceededBy)} مازاد
                        </div>
                      </div>
                    ) : parsed.hasInput && parsed.total > 0 ? (
                      <div className="text-end text-xs tabular-nums space-y-0.5">
                        <div className="font-semibold text-[#0D7A5F]">
                          سالم {formatFaNumber(parsed.undamaged)}
                        </div>
                        <div className="font-semibold text-[#B45309]">
                          آسیب {formatFaNumber(parsed.damaged)}
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs font-medium text-slate-400">
                        ثبت نشده
                      </span>
                    )}
                    <ChevronLeft className="w-4 h-4 text-slate-400" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
