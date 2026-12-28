import { useState } from 'react';
import { ChevronDown, ChevronUp, Code2, Download, FileSpreadsheet } from 'lucide-react';
import type { DispatchRecord } from '../types.ts';
import { formatFaDateTime, formatFaNumber } from '../utils/format.ts';

interface HistoryViewProps {
  dispatches: DispatchRecord[];
  loading: boolean;
  canExport: boolean;
  onDownloadCsv: (record: DispatchRecord) => void;
}

export function HistoryView({ dispatches, loading, canExport, onDownloadCsv }: HistoryViewProps) {
  const [expandedId, setExpandedId] = useState<string | null>(dispatches[0]?.id ?? null);
  const [payloadId, setPayloadId] = useState<string | null>(null);

  if (loading && dispatches.length === 0) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
        در حال دریافت تاریخچه ارسال‌ها...
      </div>
    );
  }

  if (dispatches.length === 0) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-2">
        <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto" />
        <h3 className="text-base font-bold text-slate-900">هنوز سبد ضایعاتی ارسال نشده است</h3>
        <p className="text-sm text-slate-500 max-w-md mx-auto leading-6">
          پس از ثبت مقادیر آسیب دیده و آسیب ندیده و زدن دکمه «تایید نهایی و ارسال»، رسید هر ارسال و فایل اکسل آن در این بخش نمایش داده می‌شود.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900">تاریخچه سبدهای ارسال‌شده</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            مجموع {formatFaNumber(dispatches.length)} حواله ثبت‌شده در API کاردکس
          </p>
        </div>
      </div>

      <div className="space-y-3">
        {dispatches.map((record) => {
          const isOpen = expandedId === record.id;
          const showPayload = payloadId === record.id;

          return (
            <article
              key={record.id}
              className="rounded-2xl bg-white border border-slate-200 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setExpandedId(isOpen ? null : record.id)}
                className="w-full p-4 sm:p-5 text-start flex items-start justify-between gap-4 hover:bg-slate-50 transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-sm sm:text-base font-bold text-slate-900">
                    {record.vendorName}
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    <span className="font-mono text-[#0F2942] font-medium">{record.trackingCode}</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span>{formatFaDateTime(record.submittedAt)}</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span>{formatFaNumber(record.filledItemCount)} کالا</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 tabular-nums">
                  <div className="text-end text-xs">
                    <div className="font-bold text-slate-900">
                      کل: {formatFaNumber(record.totalSent)}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      <span className="text-[#0D7A5F]">سالم {formatFaNumber(record.totalUndamaged)}</span>
                      <span className="mx-1" aria-hidden="true">·</span>
                      <span className="text-[#B45309]">آسیب {formatFaNumber(record.totalDamaged)}</span>
                    </div>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="w-5 h-5 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-5 h-5 text-slate-400" />
                  )}
                </div>
              </button>

              {isOpen && (
                <div className="border-t border-slate-100 p-4 sm:p-5 space-y-4 bg-slate-50/50">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
                    <span>ثبت‌کننده: <strong className="text-slate-900">{record.operatorName}</strong></span>
                    {record.driverName && (
                      <span>راننده: <strong className="text-slate-900">{record.driverName}</strong></span>
                    )}
                    {record.vehiclePlate && (
                      <span>پلاک: <strong className="text-slate-900">{record.vehiclePlate}</strong></span>
                    )}
                    {record.note && (
                      <span>توضیح: <strong className="text-slate-900">{record.note}</strong></span>
                    )}
                  </div>

                  {canExport && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onDownloadCsv(record)}
                        className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>دانلود اکسل (CSV)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayloadId(showPayload ? null : record.id)}
                        className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        <span>{showPayload ? 'بستن JSON ارسالی' : 'مشاهده ساختار JSON API'}</span>
                      </button>
                    </div>
                  )}

                  {canExport && showPayload && (
                    <pre
                      dir="ltr"
                      className="rounded-xl bg-slate-900 text-slate-100 p-4 text-xs font-mono overflow-x-auto max-h-60 leading-5"
                    >
                      {JSON.stringify(
                        {
                          trackingCode: record.trackingCode,
                          vendorId: record.vendorId,
                          submittedAt: record.submittedAt,
                          operatorName: record.operatorName,
                          driverName: record.driverName,
                          vehiclePlate: record.vehiclePlate,
                          items: record.items.map((it) => ({
                            productCode: it.productCode,
                            damaged: it.damaged,
                            undamaged: it.undamaged,
                            totalSent: it.totalSent,
                          })),
                        },
                        null,
                        2,
                      )}
                    </pre>
                  )}

                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-start">
                        <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="py-2.5 px-3 font-semibold text-start">کد</th>
                            <th className="py-2.5 px-3 font-semibold text-start">نام کالا</th>
                            <th className="py-2.5 px-3 font-semibold text-center">موجودی قبل</th>
                            <th className="py-2.5 px-3 font-semibold text-center text-[#0D7A5F]">آسیب ندیده</th>
                            <th className="py-2.5 px-3 font-semibold text-center text-[#B45309]">آسیب دیده</th>
                            <th className="py-2.5 px-3 font-semibold text-end">جمع ارسالی</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {record.items.map((item) => (
                            <tr key={item.productCode}>
                              <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">{item.productCode}</td>
                              <td className="py-2.5 px-3 font-medium text-slate-900 min-w-[200px]">{item.name}</td>
                              <td className="py-2.5 px-3 text-center text-slate-600">{formatFaNumber(item.totalStockBefore)}</td>
                              <td className="py-2.5 px-3 text-center font-semibold text-[#0D7A5F]">{formatFaNumber(item.undamaged)}</td>
                              <td className="py-2.5 px-3 text-center font-semibold text-[#B45309]">{formatFaNumber(item.damaged)}</td>
                              <td className="py-2.5 px-3 text-end font-bold text-[#0F2942]">{formatFaNumber(item.totalSent)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
