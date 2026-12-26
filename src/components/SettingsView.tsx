import { useEffect, useState } from 'react';
import { Check, RotateCcw, Save, Trash2 } from 'lucide-react';
import type { ApiSettings } from '../types.ts';

interface SettingsViewProps {
  settings: ApiSettings;
  onSaveSettings: (next: ApiSettings) => Promise<void>;
  onClearCurrentDraft: () => void;
  onResetCatalogStock: () => Promise<void>;
  draftFilledCount: number;
}

export function SettingsView({
  settings,
  onSaveSettings,
  onClearCurrentDraft,
  onResetCatalogStock,
  draftFilledCount,
}: SettingsViewProps) {
  const [form, setForm] = useState<ApiSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      await onSaveSettings(form);
      setFeedback('تنظیمات اتصال و کاردکس ذخیره شد.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات');
    } finally {
      setSaving(false);
    }
  };

  const handleResetStock = async () => {
    setResetting(true);
    setFeedback(null);
    try {
      await onResetCatalogStock();
      setFeedback('موجودی اولیه اقلام کاردکس بازنشانی شد.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-5">
      <form onSubmit={handleSave} className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">تنظیمات اتصال API کاردکس سولیکو</h2>
          <p className="text-xs text-slate-500 mt-1 leading-6">
            به‌صورت پیش‌فرض برنامه از سرویس API داخلی (شامل ۴۰۰ قلم محصول کارخانه آمل و سایر کارخانه‌ها) استفاده می‌کند. آدرس وب‌سرویس سازمان را نیز می‌توانید برای مستندسازی اتصال نهایی تنظیم کنید.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setForm((p) => ({ ...p, mode: 'internal' }))}
            className={`min-h-[42px] rounded-lg text-xs font-semibold transition-colors ${
              form.mode === 'internal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            سرویس API داخلی آماده
          </button>
          <button
            type="button"
            onClick={() => setForm((p) => ({ ...p, mode: 'external' }))}
            className={`min-h-[42px] rounded-lg text-xs font-semibold transition-colors ${
              form.mode === 'external' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            پیکربندی آدرس API سازمان
          </button>
        </div>

        <div>
          <label htmlFor="cfg-operator" className="block text-xs font-medium text-slate-700 mb-1">
            نام پیش‌فرض انباردار ثبت‌کننده
          </label>
          <input
            id="cfg-operator"
            type="text"
            maxLength={80}
            value={form.defaultOperator}
            onChange={(e) => setForm((p) => ({ ...p, defaultOperator: e.target.value }))}
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0F2942]"
          />
        </div>

        <div>
          <label htmlFor="cfg-base" className="block text-xs font-medium text-slate-700 mb-1">
            آدرس پایه وب‌سرویس (Base URL)
          </label>
          <input
            id="cfg-base"
            type="url"
            dir="ltr"
            maxLength={240}
            value={form.baseUrl}
            onChange={(e) => setForm((p) => ({ ...p, baseUrl: e.target.value }))}
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 font-mono text-xs text-left focus:outline-none focus:border-[#0F2942]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="cfg-get" className="block text-xs font-medium text-slate-700 mb-1">
              مسیر دریافت سبد (GET)
            </label>
            <input
              id="cfg-get"
              type="text"
              dir="ltr"
              maxLength={120}
              value={form.basketEndpoint}
              onChange={(e) => setForm((p) => ({ ...p, basketEndpoint: e.target.value }))}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 font-mono text-xs text-left focus:outline-none focus:border-[#0F2942]"
            />
          </div>
          <div>
            <label htmlFor="cfg-post" className="block text-xs font-medium text-slate-700 mb-1">
              مسیر ارسال نهایی (POST)
            </label>
            <input
              id="cfg-post"
              type="text"
              dir="ltr"
              maxLength={120}
              value={form.submitEndpoint}
              onChange={(e) => setForm((p) => ({ ...p, submitEndpoint: e.target.value }))}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 font-mono text-xs text-left focus:outline-none focus:border-[#0F2942]"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
            {errorMsg}
          </div>
        )}
        {feedback && (
          <div className="rounded-xl bg-[#F4FAF8] border border-[#0D7A5F]/20 px-3.5 py-2.5 text-xs text-[#0D7A5F] inline-flex items-center gap-1.5 w-full">
            <Check className="w-4 h-4 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="min-h-[46px] px-5 rounded-xl bg-[#0F2942] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#163B5E] disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'در حال ذخیره...' : 'ذخیره تنظیمات'}</span>
        </button>
      </form>

      {/* Maintenance actions */}
      <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">مدیریت پیش‌نویس و داده‌های آزمایشی</h3>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            disabled={draftFilledCount === 0}
            onClick={onClearCurrentDraft}
            className="min-h-[44px] px-4 rounded-xl border border-red-200 text-red-700 bg-red-50/50 hover:bg-red-50 text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40"
          >
            <Trash2 className="w-4 h-4" />
            <span>پاک کردن پیش‌نویس کارخانه فعلی</span>
          </button>
          <button
            type="button"
            disabled={resetting}
            onClick={() => void handleResetStock()}
            className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40"
          >
            <RotateCcw className="w-4 h-4" />
            <span>{resetting ? 'در حال بازنشانی...' : 'بازنشانی موجودی اولیه کاردکس'}</span>
          </button>
        </div>
      </section>
    </div>
  );
}
