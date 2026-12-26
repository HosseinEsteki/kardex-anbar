import { useEffect, useRef, useState } from 'react';
import { Camera, Search, X, AlertCircle } from 'lucide-react';
import type { WasteItem } from '../types.ts';
import { formatFaNumber, normalizeSearchText } from '../utils/format.ts';

interface BarcodeScannerModalProps {
  open: boolean;
  items: WasteItem[];
  onClose: () => void;
  onDetected: (item: WasteItem) => void;
}

interface DetectedBarcode {
  rawValue?: string;
}

interface BarcodeDetectorInstance {
  detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]>;
}

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorInstance;

export function BarcodeScannerModal({ open, items, onClose, onDetected }: BarcodeScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [notFoundMsg, setNotFoundMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setManualCode('');
      setNotFoundMsg(null);
      setCameraError(null);
      setCameraActive(false);
      return;
    }

    let stream: MediaStream | null = null;
    let rafId: number | null = null;
    let cancelled = false;

    const findByCode = (raw: string): WasteItem | undefined => {
      const q = normalizeSearchText(raw);
      return items.find(
        (it) => normalizeSearchText(it.barcode) === q || normalizeSearchText(it.productCode) === q,
      );
    };

    async function startCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('دسترسی به دوربین در این مرورگر فعال نیست. کد محصول یا بارکد را دستی وارد کنید.');
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setCameraActive(true);
        }

        const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
        if (!Detector) {
          setCameraError('اسکن خودکار بارکد روی این مرورگر پشتیبانی نمی‌شود. می‌توانید کد یا بارکد را در کادر پایین وارد کنید.');
          return;
        }

        const detector = new Detector({ formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'qr_code'] });
        const tick = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            if (videoRef.current.readyState >= 2) {
              const results = await detector.detect(videoRef.current);
              for (const res of results) {
                const value = res.rawValue?.trim();
                if (!value) continue;
                const found = findByCode(value);
                if (found) {
                  onDetected(found);
                  return;
                }
                setNotFoundMsg(`بارکد ${value} در سبد این کارخانه یافت نشد.`);
              }
            }
          } catch {
            // Keep scanning quietly
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        setCameraError('مجوز دوربین داده نشد یا دوربین در دسترس نیست. کد کالا را دستی وارد کنید.');
      }
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        cancelled = true;
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (stream) {
          stream.getTracks().forEach((t) => t.stop());
          stream = null;
        }
        setCameraActive(false);
        setCameraError('دوربین به دلیل خارج شدن از صفحه متوقف شد. برای ادامه پنجره را دوباره باز کنید.');
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    void startCamera();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [open, items, onDetected]);

  if (!open) return null;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = normalizeSearchText(manualCode);
    if (!q) return;
    const exact = items.find(
      (it) => normalizeSearchText(it.barcode) === q || normalizeSearchText(it.productCode) === q,
    );
    const partial =
      exact ??
      (q.length >= 4
        ? items.find(
            (it) => normalizeSearchText(it.barcode).endsWith(q) || normalizeSearchText(it.productCode).includes(q),
          )
        : undefined);
    if (partial) {
      onDetected(partial);
    } else {
      setNotFoundMsg(
        q.length < 4
          ? 'کد یا بارکد دقیق را کامل وارد کنید (حداقل ۴ رقم برای جستجوی جزئی).'
          : 'کالایی با این کد محصول یا بارکد در سبد کارخانه فعلی پیدا نشد.',
      );
    }
  };

  const sampleItems = items.slice(0, 3);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="اسکن بارکد یا ورود کد محصول"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3 sm:hidden" />
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <Camera className="w-5 h-5 text-[#0F2942]" />
            <h2 className="text-base font-bold text-slate-900">اسکن بارکد یا جستجوی کد</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="relative aspect-[16/10] w-full rounded-xl bg-slate-900 overflow-hidden flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
            />
            {cameraActive && (
              <div className="pointer-events-none absolute inset-6 border-2 border-white/75 rounded-lg" />
            )}
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center text-slate-200">
                <Camera className="w-8 h-8 mb-2 text-slate-400" />
                <p className="text-sm leading-6">
                  {cameraError ?? 'در حال راه‌اندازی دوربین برای اسکن بارکد روی جعبه...'}
                </p>
              </div>
            )}
          </div>

          {notFoundMsg && (
            <div className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{notFoundMsg}</span>
            </div>
          )}

          <form onSubmit={handleManualSubmit} className="space-y-3">
            <label htmlFor="manual-barcode" className="block text-sm font-medium text-slate-700">
              ورود دستی بارکد یا کد محصول
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="manual-barcode"
                  type="text"
                  inputMode="numeric"
                  maxLength={32}
                  dir="ltr"
                  value={manualCode}
                  onChange={(e) => {
                    setManualCode(e.target.value);
                    setNotFoundMsg(null);
                  }}
                  placeholder="مثلاً 101001 یا 6260110000018"
                  className="w-full min-h-[46px] ps-10 pe-3 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
                />
              </div>
              <button
                type="submit"
                className="min-h-[46px] px-5 rounded-xl bg-[#0F2942] text-white text-sm font-semibold hover:bg-[#163B5E] active:scale-[0.98] transition whitespace-nowrap shrink-0"
              >
                یافتن کالا
              </button>
            </div>
          </form>

          {sampleItems.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <p className="text-xs text-slate-500 mb-2">نمونه سریع برای تست اسکن:</p>
              <div className="space-y-1.5">
                {sampleItems.map((it) => (
                  <button
                    key={it.productCode}
                    type="button"
                    onClick={() => onDetected(it)}
                    className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-lg text-start text-sm hover:bg-slate-50 border border-slate-200 transition-colors"
                  >
                    <span className="truncate font-medium text-slate-800">{it.name}</span>
                    <span className="font-mono text-xs tabular-nums text-slate-500 shrink-0 ms-3">
                      {it.productCode} · موجودی {formatFaNumber(it.totalStock)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
