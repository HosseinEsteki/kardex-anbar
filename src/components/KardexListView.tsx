import { memo, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { DraftMap, ItemDraftEntry, ListFilter, ListSort, WasteItem } from '../types.ts';
import {
  buildSearchIndex,
  formatFaNumber,
  normalizeSearchText,
  parseDraftEntry,
  sanitizeIntegerInput,
  scoreSearchMatch,
} from '../utils/format.ts';

interface KardexListViewProps {
  items: WasteItem[];
  drafts: DraftMap;
  categories: string[];
  filter: ListFilter;
  onFilterChange: (f: ListFilter) => void;
  sort: ListSort;
  onSortChange: (s: ListSort) => void;
  selectedCategory: string;
  onSelectCategory: (cat: string) => void;
  onInlineChange: (productCode: string, field: 'damaged' | 'undamaged', value: string) => void;
  onOpenSheet: (item: WasteItem) => void;
}

interface RowProps {
  item: WasteItem;
  entry: ItemDraftEntry | undefined;
  onInlineChange: (productCode: string, field: 'damaged' | 'undamaged', value: string) => void;
  onOpenSheet: (item: WasteItem) => void;
}

const KardexRow = memo(function KardexRow({ item, entry, onInlineChange, onOpenSheet }: RowProps) {
  const parsed = parseDraftEntry(entry, item.totalStock);

  return (
    <div
      className={`px-4 py-3 transition-colors border-b border-slate-100 last:border-b-0 ${
        parsed.isExceeded
          ? 'bg-red-50/70'
          : parsed.hasInput && parsed.total > 0
            ? 'bg-[#FAFCFB]'
            : 'bg-white'
      }`}
    >
      <div className="flex flex-col lg:grid lg:grid-cols-12 lg:items-center gap-3">
        {/* Product info */}
        <button
          type="button"
          onClick={() => onOpenSheet(item)}
          className="lg:col-span-5 text-start min-w-0 flex flex-col justify-center"
        >
          <span className="text-sm font-semibold text-slate-900 leading-snug">
            {item.name}
          </span>
          <span className="mt-1 text-xs text-slate-500 tabular-nums">
            <span className="font-mono text-slate-600">{item.productCode}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{item.category}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{item.shelfZone}</span>
          </span>
        </button>

        {/* Stock */}
        <div className="lg:col-span-2 flex items-center justify-between lg:block text-xs sm:text-sm tabular-nums">
          <span className="text-slate-500 lg:hidden">موجودی کل انبار</span>
          <div className="font-semibold text-slate-900">
            {formatFaNumber(item.totalStock)}{' '}
            <span className="text-xs font-normal text-slate-500">{item.unit}</span>
          </div>
          <div className="hidden lg:block text-xs mt-0.5 text-slate-500">
            {parsed.isExceeded ? (
              <span className="text-red-700 font-semibold">
                +{formatFaNumber(parsed.exceededBy)} مازاد
              </span>
            ) : (
              <span>باقیمانده: {formatFaNumber(parsed.remaining)}</span>
            )}
          </div>
        </div>

        {/* Inputs */}
        <div className="lg:col-span-4 grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-medium text-[#0D7A5F] mb-1 lg:sr-only">
              آسیب ندیده
            </label>
            <input
              type="text"
              inputMode="numeric"
              aria-label={`تعداد آسیب ندیده برای ${item.name}`}
              value={entry?.undamaged ?? ''}
              onChange={(e) => onInlineChange(item.productCode, 'undamaged', sanitizeIntegerInput(e.target.value))}
              placeholder="آسیب ندیده"
              className={`w-full min-h-[44px] px-2.5 text-center text-sm font-semibold font-mono tabular-nums rounded-xl border bg-white focus:outline-none focus:ring-2 transition ${
                parsed.isExceeded
                  ? 'border-red-400 text-red-700 focus:ring-red-200'
                  : 'border-slate-300 text-slate-900 focus:border-[#0D7A5F] focus:ring-[#0D7A5F]/20'
              }`}
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#B45309] mb-1 lg:sr-only">
              آسیب دیده
            </label>
            <input
              type="text"
              inputMode="numeric"
              aria-label={`تعداد آسیب دیده برای ${item.name}`}
              value={entry?.damaged ?? ''}
              onChange={(e) => onInlineChange(item.productCode, 'damaged', sanitizeIntegerInput(e.target.value))}
              placeholder="آسیب دیده"
              className={`w-full min-h-[44px] px-2.5 text-center text-sm font-semibold font-mono tabular-nums rounded-xl border bg-white focus:outline-none focus:ring-2 transition ${
                parsed.isExceeded
                  ? 'border-red-400 text-red-700 focus:ring-red-200'
                  : 'border-slate-300 text-slate-900 focus:border-[#B45309] focus:ring-[#B45309]/20'
              }`}
            />
          </div>
        </div>

        {/* Row total / action */}
        <div className="lg:col-span-1 flex items-center justify-between lg:justify-end gap-2 tabular-nums">
          <div className="text-xs lg:text-end">
            {parsed.isExceeded ? (
              <span className="text-red-700 font-bold inline-flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>بیش از موجودی</span>
              </span>
            ) : parsed.hasInput && parsed.total > 0 ? (
              <span className="font-bold text-[#0F2942]">
                {formatFaNumber(parsed.total)}
              </span>
            ) : (
              <span className="text-slate-400">—</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onOpenSheet(item)}
            className="lg:hidden min-h-[36px] px-3 rounded-lg bg-slate-100 text-xs font-medium text-slate-700 hover:bg-slate-200"
          >
            ثبت سریع
          </button>
        </div>
      </div>

      {parsed.isExceeded && (
        <p className="mt-2 lg:hidden text-xs font-medium text-red-700">
          جمع وارد شده ({formatFaNumber(parsed.total)}) از موجودی کل ({formatFaNumber(item.totalStock)}) بیشتر است.
        </p>
      )}
    </div>
  );
});

const PAGE_STEP = 60;

export function KardexListView({
  items,
  drafts,
  categories,
  filter,
  onFilterChange,
  sort,
  onSortChange,
  selectedCategory,
  onSelectCategory,
  onInlineChange,
  onOpenSheet,
}: KardexListViewProps) {
  const [listSearch, setListSearch] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);

  const searchIndex = useMemo(() => buildSearchIndex(items), [items]);

  const counts = useMemo(() => {
    let filled = 0;
    let empty = 0;
    let error = 0;
    for (const item of items) {
      const parsed = parseDraftEntry(drafts[item.productCode], item.totalStock);
      if (parsed.isExceeded || parsed.isInvalidNumber) error++;
      if (parsed.hasInput && parsed.total > 0) filled++;
      else empty++;
    }
    return { all: items.length, filled, empty, error };
  }, [items, drafts]);

  const filteredItems = useMemo(() => {
    const normalized = normalizeSearchText(listSearch);
    const tokens = normalized ? normalized.split(' ').filter(Boolean) : [];

    const matched = searchIndex
      .filter((indexed) => {
        if (selectedCategory !== 'all' && indexed.item.category !== selectedCategory) return false;
        const parsed = parseDraftEntry(drafts[indexed.item.productCode], indexed.item.totalStock);
        if (filter === 'filled' && !(parsed.hasInput && parsed.total > 0)) return false;
        if (filter === 'empty' && parsed.hasInput && parsed.total > 0) return false;
        if (filter === 'error' && !(parsed.isExceeded || parsed.isInvalidNumber)) return false;
        return scoreSearchMatch(indexed, normalized, tokens) > 0;
      })
      .map((indexed) => indexed.item);

    matched.sort((a, b) => {
      switch (sort) {
        case 'code':
          return a.productCode.localeCompare(b.productCode);
        case 'name':
          return a.name.localeCompare(b.name, 'fa');
        case 'stock_desc':
          return b.totalStock - a.totalStock;
        case 'recent': {
          const ta = drafts[a.productCode]?.updatedAt ?? 0;
          const tb = drafts[b.productCode]?.updatedAt ?? 0;
          if (tb !== ta) return tb - ta;
          return a.productCode.localeCompare(b.productCode);
        }
        case 'category':
        default: {
          const catCmp = a.category.localeCompare(b.category, 'fa');
          if (catCmp !== 0) return catCmp;
          return a.name.localeCompare(b.name, 'fa');
        }
      }
    });

    return matched;
  }, [searchIndex, selectedCategory, filter, drafts, listSearch, sort]);

  const shownItems = filteredItems.slice(0, visibleLimit);
  const remainingCount = Math.max(0, filteredItems.length - shownItems.length);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3.5">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={listSearch}
              onChange={(e) => {
                setListSearch(e.target.value);
                setVisibleLimit(PAGE_STEP);
              }}
              placeholder="فیلتر در لیست ۴۰۰ قلمی (نام، کد یا راهرو)..."
              className="w-full min-h-[44px] ps-10 pe-10 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            />
            {listSearch && (
              <button
                type="button"
                onClick={() => setListSearch('')}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 absolute end-1 top-1/2 -translate-y-1/2"
                aria-label="پاک کردن"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ArrowUpDown className="w-4 h-4 text-slate-500 shrink-0" />
            <select
              aria-label="مرتب‌سازی لیست"
              value={sort}
              onChange={(e) => onSortChange(e.target.value as ListSort)}
              className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            >
              <option value="category">گروه‌بندی بر اساس دسته</option>
              <option value="recent">آخرین ویرایش‌شده</option>
              <option value="code">کد محصول</option>
              <option value="name">نام محصول (الفبایی)</option>
              <option value="stock_desc">بیشترین موجودی انبار</option>
            </select>
          </div>
        </div>

        {/* Status Filter Segmented Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => { onFilterChange('all'); setVisibleLimit(PAGE_STEP); }}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold tabular-nums whitespace-nowrap transition-colors ${
                filter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              همه ({formatFaNumber(counts.all)})
            </button>
            <button
              type="button"
              onClick={() => { onFilterChange('filled'); setVisibleLimit(PAGE_STEP); }}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold tabular-nums whitespace-nowrap transition-colors ${
                filter === 'filled' ? 'bg-white text-[#0D7A5F] shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ثبت‌شده ({formatFaNumber(counts.filled)})
            </button>
            <button
              type="button"
              onClick={() => { onFilterChange('empty'); setVisibleLimit(PAGE_STEP); }}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold tabular-nums whitespace-nowrap transition-colors ${
                filter === 'empty' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              خالی ({formatFaNumber(counts.empty)})
            </button>
            <button
              type="button"
              onClick={() => { onFilterChange('error'); setVisibleLimit(PAGE_STEP); }}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold tabular-nums whitespace-nowrap transition-colors ${
                filter === 'error'
                  ? 'bg-red-600 text-white shadow-xs'
                  : counts.error > 0
                    ? 'text-red-700 hover:bg-red-50'
                    : 'text-slate-500'
              }`}
            >
              خطا ({formatFaNumber(counts.error)})
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar ms-auto">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden sm:block" />
            <select
              aria-label="فیلتر گروه کالایی"
              value={selectedCategory}
              onChange={(e) => {
                onSelectCategory(e.target.value);
                setVisibleLimit(PAGE_STEP);
              }}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 focus:outline-none focus:border-[#0F2942]"
            >
              <option value="all">همه گروه‌های کالایی</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Kardex table / list */}
      <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        {/* Desktop table header */}
        <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
          <div className="col-span-5">نام و مشخصات کالا</div>
          <div className="col-span-2">موجودی کل انبار</div>
          <div className="col-span-4 grid grid-cols-2 gap-2.5 text-center">
            <span className="text-[#0D7A5F]">آسیب ندیده</span>
            <span className="text-[#B45309]">آسیب دیده</span>
          </div>
          <div className="col-span-1 text-end">جمع</div>
        </div>

        {shownItems.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            هیچ کالایی با فیلتر فعلی یافت نشد.
          </div>
        ) : (
          <div>
            {shownItems.map((item) => (
              <KardexRow
                key={item.productCode}
                item={item}
                entry={drafts[item.productCode]}
                onInlineChange={onInlineChange}
                onOpenSheet={onOpenSheet}
              />
            ))}
          </div>
        )}

        {remainingCount > 0 && (
          <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-center gap-3">
            <span className="text-xs text-slate-600 tabular-nums">
              نمایش {formatFaNumber(shownItems.length)} از {formatFaNumber(filteredItems.length)} کالا
            </span>
            <button
              type="button"
              onClick={() => setVisibleLimit((prev) => prev + PAGE_STEP)}
              className="min-h-[42px] px-5 rounded-xl bg-[#0F2942] text-white text-xs font-semibold hover:bg-[#163B5E] transition-colors"
            >
              نمایش {formatFaNumber(Math.min(PAGE_STEP, remainingCount))} مورد دیگر
            </button>
            <button
              type="button"
              onClick={() => setVisibleLimit(filteredItems.length)}
              className="min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
            >
              نمایش همه
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
