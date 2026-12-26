import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Send,
  X,
} from 'lucide-react';
import type { DispatchRecord, DraftMap, Vendor, WasteItem } from '../types.ts';
import { formatFaDateTime, formatFaNumber, parseDraftEntry } from '../utils/format.ts';

interface ReviewSubmitModalProps {
  open: boolean;
  vendor: Vendor | undefined;
  items: WasteItem[];
  drafts: DraftMap;
  defaultOperator: string;
  isOnline: boolean;
  submitting: boolean;
  submitError: string | null;
  receipt: DispatchRecord | null;
  onClose: () => void;
  onSubmit: (meta: {
    driverName: string;
    vehiclePlate: string;
    operatorName: string;
    note: string;
  }) => void;
  onJumpToErrors: () => void;
  onEditItem: (item: WasteItem) => void;
}

export function ReviewSubmitModal({
  open,
  vendor,
  items,
  drafts,
  defaultOperator,
  isOnline,
  submitting,
  submitError,
  receipt,
  onClose,
  onSubmit,
  onJumpToErrors,
  onEditItem,
}: ReviewSubmitModalProps) {
  const [driverName, setDriverName] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [operatorName, setOperatorName] = useState(defaultOperator);
  const [note, setNote] = useState('');

  useEffect(() => {
    setOperatorName(defaultOperator);
  }, [defaultOperator]);

  const summary = useMemo(() => {
    const filled: { item: WasteItem; damaged: number; undamaged: number; total: number }[] = [];
    const errors: { item: WasteItem; total: number; exceededBy: number }[] = [];
    let totalDamaged = 0;
    let totalUndamaged = 0;

    for (const item of items) {
      const parsed = parseDraftEntry(drafts[item.productCode], item.totalStock);
      if (parsed.isExceeded || parsed.isInvalidNumber) {
        errors.push({ item, total: parsed.total, exceededBy: parsed.exceededBy });
      }
      if (parsed.hasInput && parsed.total > 0) {
        filled.push({ item, damaged: parsed.damaged, undamaged: parsed.undamaged, total: parsed.total });
        totalDamaged += parsed.damaged;
        totalUndamaged += parsed.undamaged;
      }
    }

    return {
      filled,
      errors,
      totalDamaged,
      totalUndamaged,
      totalSent: totalDamaged + totalUndamaged,
    };
  }, [items, drafts]);

  if (!open) return null;

  const canSubmit = summary.filled.length > 0 && summary.errors.length === 0 && !submitting && isOnline;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="بررسی و تایید نهایی سبد ارسال ضایعات"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl bg-white shadow-xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3 sm:hidden" />

        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              {receipt ? 'رسید تایید و ارسال به کاردکس' : 'بررسی و تایید نهایی سبد ارسال'}
            </h2>
            {vendor && !receipt && (
              <p className="text-xs text-slate-500 mt-0.5">{vendor.name}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Receipt State */}
        {receipt ? (
          <div className="p-6 space-y-5 overflow-y-auto">
            <div className="rounded-2xl bg-[#F4FAF8] border border-[#0D7A5F]/20 p-5 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-[#0D7A5F] mx-auto" />
              <h3 className="text-lg font-bold text-slate-900">سبد ضایعات با موفقیت در کاردکس ثبت شد</h3>
              <p className="text-sm text-slate-600 tabular-nums">
                شماره پیگیری: <strong className="font-mono text-[#0F2942]">{receipt.trackingCode}</strong>
              </p>
              <p className="text-xs text-slate-500">{formatFaDateTime(receipt.submittedAt)}</p>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center tabular-nums">
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-xs text-slate-500">ردیف ارسالی</div>
                <div className="mt-1 text-lg font-bold text-slate-900">{formatFaNumber(receipt.filledItemCount)}</div>
              </div>
              <div className="rounded-xl bg-[#F4FAF8] p-3">
                <div className="text-xs text-[#0D7A5F]">آسیب ندیده</div>
                <div className="mt-1 text-lg font-bold text-[#0D7A5F]">{formatFaNumber(receipt.totalUndamaged)}</div>
              </div>
              <div className="rounded-xl bg-[#FFF9F0] p-3">
                <div className="text-xs text-[#B45309]">آسیب دیده</div>
                <div className="mt-1 text-lg font-bold text-[#B45309]">{formatFaNumber(receipt.totalDamaged)}</div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <a
                href={`/api/dispatches/${encodeURIComponent(receipt.id)}/csv`}
                download
                rel="noopener noreferrer"
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>دانلود فایل اکسل (CSV)</span>
              </a>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0F2942] text-white text-sm font-semibold hover:bg-[#163B5E]"
              >
                بستن و بازگشت به سبد
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="p-5 space-y-4 overflow-y-auto">
              {/* Totals */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                <div className="rounded-xl bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">کالای ثبت‌شده</div>
                  <div className="mt-1 text-base font-bold text-slate-900">
                    {formatFaNumber(summary.filled.length)} از {formatFaNumber(items.length)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F4FAF8] p-3">
                  <div className="text-xs text-[#0D7A5F]">آسیب ندیده</div>
                  <div className="mt-1 text-base font-bold text-[#0D7A5F]">
                    {formatFaNumber(summary.totalUndamaged)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#FFF9F0] p-3">
                  <div className="text-xs text-[#B45309]">آسیب دیده</div>
                  <div className="mt-1 text-base font-bold text-[#B45309]">
                    {formatFaNumber(summary.totalDamaged)}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-100 p-3">
                  <div className="text-xs text-slate-600">جمع کل ارسال</div>
                  <div className="mt-1 text-base font-bold text-[#0F2942]">
                    {formatFaNumber(summary.totalSent)}
                  </div>
                </div>
              </div>

              {!isOnline && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                  <span>اتصال اینترنت قطع است. پیش‌نویس شما روی گوشی ذخیره شده؛ پس از اتصال دوباره ارسال کنید.</span>
                </div>
              )}

              {summary.errors.length > 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-red-800">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{formatFaNumber(summary.errors.length)} کالا بیش از موجودی انبار ثبت شده است</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onJumpToErrors();
                      }}
                      className="text-xs font-semibold text-red-800 underline underline-offset-4 whitespace-nowrap"
                    >
                      مشاهده خطاها
                    </button>
                  </div>
                  <p className="text-xs text-red-700 leading-6">
                    تا زمانی که جمع آسیب دیده و آسیب ندیده برای همه کالاها کمتر یا مساوی موجودی کل نباشد، امکان تایید نهایی وجود ندارد.
                  </p>
                </div>
              )}

              {submitError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  {submitError}
                </div>
              )}

              {/* Dispatch metadata inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="meta-operator" className="block text-xs font-medium text-slate-600 mb-1">
                    نام انباردار / ثبت‌کننده
                  </label>
                  <input
                    id="meta-operator"
                    type="text"
                    maxLength={80}
                    value={operatorName}
                    onChange={(e) => setOperatorName(e.target.value)}
                    placeholder="نام و نام خانوادگی"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0F2942]"
                  />
                </div>
                <div>
                  <label htmlFor="meta-driver" className="block text-xs font-medium text-slate-600 mb-1">
                    نام راننده (اختیاری)
                  </label>
                  <input
                    id="meta-driver"
                    type="text"
                    maxLength={80}
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    placeholder="مثلاً محمد رضایی"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0F2942]"
                  />
                </div>
                <div>
                  <label htmlFor="meta-plate" className="block text-xs font-medium text-slate-600 mb-1">
                    شماره پلاک خودرو (اختیاری)
                  </label>
                  <input
                    id="meta-plate"
                    type="text"
                    maxLength={40}
                    value={vehiclePlate}
                    onChange={(e) => setVehiclePlate(e.target.value)}
                    placeholder="مثلاً ۶۲ ع ۴۸۵ ایران ۶۱"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0F2942]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="meta-note" className="block text-xs font-medium text-slate-600 mb-1">
                  توضیحات ارسال (اختیاری)
                </label>
                <input
                  id="meta-note"
                  type="text"
                  maxLength={300}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="مثلاً بارگیری پالت ۱ تا ۶ با دمای یخچالی"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0F2942]"
                />
              </div>

              {/* Filled items list */}
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-600">
                  <span>اقلام دارای مقدار ({formatFaNumber(summary.filled.length)} ردیف)</span>
                  <span>اقلام خالی ارسال نمی‌شوند</span>
                </div>

                {summary.filled.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-500">
                    هنوز برای هیچ کالایی مقداری ثبت نشده است.
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                    {summary.filled.map(({ item, damaged, undamaged, total }) => {
                      const exceeds = total > item.totalStock;
                      return (
                        <button
                          key={item.productCode}
                          type="button"
                          onClick={() => {
                            onClose();
                            onEditItem(item);
                          }}
                          className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-start hover:bg-slate-50 transition-colors ${
                            exceeds ? 'bg-red-50' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 truncate">{item.name}</div>
                            <div className="text-xs text-slate-500 tabular-nums">
                              <span className="font-mono">{item.productCode}</span>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              <span>موجودی {formatFaNumber(item.totalStock)}</span>
                            </div>
                          </div>
                          <div className="text-xs tabular-nums shrink-0 text-end">
                            <span className="font-semibold text-[#0D7A5F]">سالم {formatFaNumber(undamaged)}</span>
                            <span className="mx-1.5 text-slate-300">|</span>
                            <span className="font-semibold text-[#B45309]">آسیب {formatFaNumber(damaged)}</span>
                            {exceeds && (
                              <div className="text-[11px] font-bold text-red-700">بیش از موجودی</div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 bg-white flex gap-2 pb-safe">
              <button
                type="button"
                disabled={!canSubmit}
                onClick={() =>
                  onSubmit({
                    driverName: driverName.trim(),
                    vehiclePlate: vehiclePlate.trim(),
                    operatorName: operatorName.trim() || defaultOperator,
                    note: note.trim(),
                  })
                }
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0F2942] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#163B5E] disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98] transition"
              >
                <Send className="w-4 h-4" />
                <span>{submitting ? 'در حال ارسال به کاردکس...' : 'تایید نهایی و ارسال به API'}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[48px] px-4 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                بازگشت
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
