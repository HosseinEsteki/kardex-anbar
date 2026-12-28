import { useState } from 'react';
import { AlertCircle, KeyRound, ShieldCheck } from 'lucide-react';
import type { AuthUser } from '../types.ts';

interface AuthScreenProps {
  needsBootstrap: boolean;
  onAuthenticated: (token: string, user: AuthUser) => void;
}

export function AuthScreen({ needsBootstrap, onAuthenticated }: AuthScreenProps) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (needsBootstrap && password !== confirmPassword) {
      setErrorMsg('رمز عبور و تکرار آن یکسان نیستند.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = needsBootstrap ? '/api/auth/bootstrap' : '/api/auth/login';
      const payload = needsBootstrap
        ? { username: username.trim(), displayName: displayName.trim(), password }
        : { username: username.trim(), password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { token?: string; user?: AuthUser; error?: string };

      if (!res.ok || !data.token || !data.user) {
        setErrorMsg(data.error ?? 'ورود ناموفق بود. لطفاً دوباره تلاش کنید.');
        return;
      }

      onAuthenticated(data.token, data.user);
    } catch {
      setErrorMsg('ارتباط با سرور برقرار نشد.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F8] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-6 pt-7 pb-5 border-b border-slate-100 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-[#0F2942] text-white flex items-center justify-center mx-auto">
            {needsBootstrap ? <ShieldCheck className="w-6 h-6" /> : <KeyRound className="w-6 h-6" />}
          </div>
          <h1 className="text-xl font-bold text-[#0F2942]">کاردکس ضایعات سولیکو</h1>
          <p className="text-xs sm:text-sm text-slate-500 leading-6">
            {needsBootstrap
              ? 'راه‌اندازی اولیه: حساب سوپر ادمین را ایجاد کنید. پس از ثبت، این فرم برای همیشه قفل می‌شود.'
              : 'برای ثبت و ارسال سبد روزانه ضایعات وارد حساب کاربری خود شوید.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {needsBootstrap && (
            <div>
              <label htmlFor="auth-displayname" className="block text-xs font-semibold text-slate-700 mb-1.5">
                نام و نام خانوادگی سوپر ادمین
              </label>
              <input
                id="auth-displayname"
                type="text"
                required
                autoComplete="name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="مثلاً علی رضایی"
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-username" className="block text-xs font-semibold text-slate-700 mb-1.5">
              نام کاربری
            </label>
            <input
              id="auth-username"
              type="text"
              required
              dir="ltr"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-mono text-left text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
              رمز عبور
            </label>
            <input
              id="auth-password"
              type="password"
              required
              dir="ltr"
              autoComplete={needsBootstrap ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={needsBootstrap ? 'حداقل ۸ کاراکتر' : '••••••••'}
              className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-left text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            />
          </div>

          {needsBootstrap && (
            <div>
              <label htmlFor="auth-confirm" className="block text-xs font-semibold text-slate-700 mb-1.5">
                تکرار رمز عبور
              </label>
              <input
                id="auth-confirm"
                type="password"
                required
                dir="ltr"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="تکرار رمز عبور"
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-left text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
              />
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs sm:text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] rounded-xl bg-[#0F2942] text-white text-sm font-semibold hover:bg-[#163B5E] disabled:opacity-50 active:scale-[0.98] transition"
          >
            {submitting
              ? 'در حال بررسی...'
              : needsBootstrap
                ? 'ثبت سوپر ادمین و ورود'
                : 'ورود به سامانه'}
          </button>

          {!needsBootstrap && (
            <p className="text-center text-xs text-slate-500 pt-1">
              ساخت حساب کاربری جدید فقط توسط سوپر ادمین انجام می‌شود.
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
