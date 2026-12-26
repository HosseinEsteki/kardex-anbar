import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Minus, Plus, Trash2, X } from 'lucide-react';
import type { ItemDraftEntry, WasteItem } from '../types.ts';
import { formatFaNumber, parseDraftEntry, sanitizeIntegerInput } from '../utils/format.ts';

interface ItemEntrySheetProps {
  item: WasteItem | null;
  entry: ItemDraftEntry | undefined;
  onClose: () => void;
  onSave: (productCode: string, damaged: string, undamaged: string, focusNext: boolean) => void;
  onClear: (productCode: string) => void;
}

export function ItemEntrySheet({ item, entry, onClose, onSave, onClear }: ItemEntrySheetProps) {
  const [damaged, setDamaged] = useState('');
  const [undamaged, setUndamaged] = useState('');

  useEffect(() => {
    if (item) {
      setDamaged(entry?.damaged ?? '');
      setUndamaged(entry?.undamaged ?? '');
    }
  }, [item, entry]);

  if (!item) return null;

  const parsed = parseDraftEntry(
    { damaged, undamaged, updatedAt: Date.now() },
    item.totalStock,
  );

  const adjust = (field: 'damaged' | 'undamaged', delta: number) => {
    const current = field === 'damaged' ? damaged : undamaged;
    const base = current === '' ? 0 : Number(current);
    const next = Math.max(0, base + delta);
    const nextStr = next === 0 && current === '' ? '' : String(next);
    if (field === 'damaged') setDamaged(nextStr);
    else setUndamaged(nextStr);
  };

  const fillRemaining = (field: 'damaged' | 'undamaged') => {
    const other = field === 'damaged' ? parsed.undamaged : parsed.damaged;
    const available = Math.max(0, item.totalStock - other);
    const nextStr = available > 0 ? String(available) : '';
    if (field === 'damaged') setDamaged(nextStr);
    else setUndamaged(nextStr);
  };

  const handleConfirm = (focusNext: boolean) => {
    if (parsed.isExceeded || parsed.isInvalidNumber) return;
    onSave(item.productCode, damaged, undamaged, focusNext);
  };

  const usedPercent = item.totalStock > 0 ? Math.min(100, (parsed.total / item.totalStock) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`ثبت تعداد برای ${item.name}`}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white shadow-xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3 sm:hidden" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-slate-200">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
              {item.name}
            </h2>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              کد <span className="font-mono text-slate-700">{item.productCode}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{item.category}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{item.shelfZone}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -me-2 -mt-1 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Stock status bar */}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between text-sm">
              <div>
                <span className="text-slate-500">موجودی کل انبار: </span>
                <strong className="text-slate-900 tabular-nums font-bold">
                  {formatFaNumber(item.totalStock)} {item.unit}
                </strong>
              </div>
              <div className="tabular-nums font-semibold">
                {parsed.isExceeded ? (
                  <span className="text-red-700 inline-flex items-center gap-1">
                    <AlertTriangle className="w-4 h-4" />
                    بیش از موجودی: +{formatFaNumber(parsed.exceededBy)}
                  </span>
                ) : (
                  <span className="text-slate-600">
                    باقی‌مانده: {formatFaNumber(parsed.remaining)}
                  </span>
                )}
              </div>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
              {item.totalStock > 0 && parsed.undamaged > 0 && (
                <div
                  className={`h-full transition-all duration-150 ${parsed.isExceeded ? 'bg-red-600' : 'bg-[#0D7A5F]'}`}
                  style={{ width: `${Math.min(100, (parsed.undamaged / item.totalStock) * 100)}%` }}
                />
              )}
              {item.totalStock > 0 && parsed.damaged > 0 && (
                <div
                  className={`h-full transition-all duration-150 ${parsed.isExceeded ? 'bg-red-500' : 'bg-[#D97706]'}`}
                  style={{ width: `${Math.min(100 - Math.min(100, (parsed.undamaged / item.totalStock) * 100), (parsed.damaged / item.totalStock) * 100)}%` }}
                />
              )}
              {!parsed.hasInput && usedPercent === 0 && <div className="h-full w-0" />}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums">
              <span>جمع وارد شده: {formatFaNumber(parsed.total)} {item.unit}</span>
              <span>خالی بودن هر دو فیلد مجاز است</span>
            </div>
          </div>

          {/* Undamaged input block */}
          <div className="rounded-2xl border border-slate-200 bg-[#F8FBFA] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <label htmlFor="sheet-undamaged" className="text-sm font-bold text-[#0D7A5F]">
                ضایعات آسیب ندیده (سالم)
              </label>
              <button
                type="button"
                onClick={() => fillRemaining('undamaged')}
                className="min-h-[34px] px-2.5 rounded-lg text-xs font-medium text-[#0D7A5F] hover:bg-[#0D7A5F]/10 transition-colors"
              >
                ثبت کل باقی‌مانده
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => adjust('undamaged', -1)}
                className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 active:scale-95 transition"
                aria-label="کاهش یک واحد آسیب ندیده"
              >
                <Minus className="w-5 h-5" />
              </button>
              <input
                id="sheet-undamaged"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={undamaged}
                onChange={(e) => setUndamaged(sanitizeIntegerInput(e.target.value))}
                placeholder="خالی (۰)"
                className={`w-full min-h-[48px] text-center text-xl font-bold font-mono tabular-nums rounded-xl border bg-white focus:outline-none focus:ring-2 transition ${
                  parsed.isExceeded
                    ? 'border-red-400 text-red-700 focus:ring-red-200'
                    : 'border-slate-300 text-slate-900 focus:border-[#0D7A5F] focus:ring-[#0D7A5F]/20'
                }`}
              />
              <button
                type="button"
                onClick={() => adjust('undamaged', 1)}
                className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 active:scale-95 transition"
                aria-label="افزایش یک واحد آسیب ندیده"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {[5, 10, 20, 50].map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => adjust('undamaged', step)}
                  className="min-h-[38px] rounded-lg border border-slate-200 bg-white text-xs font-semibold tabular-nums text-slate-700 hover:border-[#0D7A5F]/40 hover:text-[#0D7A5F] active:scale-95 transition"
                >
                  +{formatFaNumber(step)}
                </button>
              ))}
            </div>
          </div>

          {/* Damaged input block */}
          <div className="rounded-2xl border border-slate-200 bg-[#FFFBF5] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <label htmlFor="sheet-damaged" className="text-sm font-bold text-[#B45309]">
                ضایعات آسیب دیده
              </label>
              <button
                type="button"
                onClick={() => fillRemaining('damaged')}
                className="min-h-[34px] px-2.5 rounded-lg text-xs font-medium text-[#B45309] hover:bg-[#B45309]/10 transition-colors"
              >
                ثبت کل باقی‌مانده
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => adjust('damaged', -1)}
                className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 active:scale-95 transition"
                aria-label="کاهش یک واحد آسیب دیده"
              >
                <Minus className="w-5 h-5" />
              </button>
              <input
                id="sheet-damaged"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={damaged}
                onChange={(e) => setDamaged(sanitizeIntegerInput(e.target.value))}
                placeholder="خالی (۰)"
                className={`w-full min-h-[48px] text-center text-xl font-bold font-mono tabular-nums rounded-xl border bg-white focus:outline-none focus:ring-2 transition ${
                  parsed.isExceeded
                    ? 'border-red-400 text-red-700 focus:ring-red-200'
                    : 'border-slate-300 text-slate-900 focus:border-[#B45309] focus:ring-[#B45309]/20'
                }`}
              />
              <button
                type="button"
                onClick={() => adjust('damaged', 1)}
                className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 active:scale-95 transition"
                aria-label="افزایش یک واحد آسیب دیده"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {[5, 10, 20, 50].map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => adjust('damaged', step)}
                  className="min-h-[38px] rounded-lg border border-slate-200 bg-white text-xs font-semibold tabular-nums text-slate-700 hover:border-[#B45309]/40 hover:text-[#B45309] active:scale-95 transition"
                >
                  +{formatFaNumber(step)}
                </button>
              ))}
            </div>
          </div>

          {parsed.isExceeded && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <p className="leading-6">
                جمع آسیب دیده و آسیب ندیده ({formatFaNumber(parsed.total)}) نباید از موجودی کل انبار ({formatFaNumber(item.totalStock)}) بیشتر باشد.
              </p>
            </div>
          )}
        </div>

        {/* Sticky footer actions */}
        <div className="p-4 border-t border-slate-200 bg-white flex flex-col gap-2 pb-safe">
          <div className="flex gap-2">
            <button
              type="button"
              disabled={parsed.isExceeded || parsed.isInvalidNumber}
              onClick={() => handleConfirm(true)}
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0F2942] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#163B5E] disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98] transition"
            >
              <Check className="w-4 h-4" />
              <span>ذخیره و کالای بعدی</span>
            </button>
            <button
              type="button"
              disabled={parsed.isExceeded || parsed.isInvalidNumber}
              onClick={() => handleConfirm(false)}
              className="min-h-[48px] px-4 rounded-xl border border-slate-300 text-slate-800 text-sm font-semibold hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98] transition whitespace-nowrap"
            >
              ذخیره
            </button>
          </div>
          {(entry?.damaged || entry?.undamaged || damaged || undamaged) && (
            <button
              type="button"
              onClick={() => {
                onClear(item.productCode);
                onClose();
              }}
              className="min-h-[40px] w-full rounded-xl text-xs font-medium text-red-700 hover:bg-red-50 flex items-center justify-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>پاک کردن مقدار این کالا (خالی بماند)</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
