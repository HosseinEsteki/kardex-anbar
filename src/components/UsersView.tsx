import { useState } from 'react';
import {
  AlertCircle,
  Check,
  KeyRound,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type { AuthUser, ManagedUser, UserRole } from '../types.ts';
import { formatFaDateTime, formatFaNumber } from '../utils/format.ts';
import { USER_ROLE_OPTIONS, getRoleLabel } from '../utils/roles.ts';

interface UsersViewProps {
  currentUser: AuthUser;
  users: ManagedUser[];
  loading: boolean;
  onCreateUser: (payload: {
    displayName: string;
    username: string;
    password: string;
    role: UserRole;
  }) => Promise<void>;
  onUpdateUser: (
    id: string,
    patch: { active?: boolean; role?: UserRole; password?: string },
  ) => Promise<void>;
  onDeleteUser: (id: string) => Promise<void>;
}

export function UsersView({
  currentUser,
  users,
  loading,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
}: UsersViewProps) {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('warehouse_keeper');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const [resetId, setResetId] = useState<string | null>(null);
  const [resetPass, setResetPass] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    setSubmitting(true);
    try {
      await onCreateUser({
        displayName: displayName.trim(),
        username: username.trim(),
        password,
        role,
      });
      setDisplayName('');
      setUsername('');
      setPassword('');
      setRole('warehouse_keeper');
      setFormSuccess('حساب کاربری جدید با موفقیت ایجاد شد.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ایجاد حساب کاربری');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (id: string) => {
    setActionError(null);
    if (resetPass.length < 6) {
      setActionError('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.');
      return;
    }
    try {
      await onUpdateUser(id, { password: resetPass });
      setResetId(null);
      setResetPass('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'خطا در تغییر رمز عبور');
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      {/* Create user form (admin only) */}
      <form
        onSubmit={handleCreate}
        className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <UserPlus className="w-5 h-5 text-[#0F2942]" />
          <h2 className="text-base font-bold text-slate-900">ایجاد حساب کاربری جدید</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="new-name" className="block text-xs font-medium text-slate-700 mb-1">
              نام و نام خانوادگی
            </label>
            <input
              id="new-name"
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="مثلاً محمد حسینی"
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0F2942]"
            />
          </div>
          <div>
            <label htmlFor="new-username" className="block text-xs font-medium text-slate-700 mb-1">
              نام کاربری
            </label>
            <input
              id="new-username"
              type="text"
              required
              dir="ltr"
              autoCapitalize="none"
              autoCorrect="off"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="hosseini"
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 font-mono text-sm text-left focus:outline-none focus:border-[#0F2942]"
            />
          </div>
          <div>
            <label htmlFor="new-pass" className="block text-xs font-medium text-slate-700 mb-1">
              رمز عبور
            </label>
            <input
              id="new-pass"
              type="password"
              required
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="حداقل ۶ کاراکتر"
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-left focus:outline-none focus:border-[#0F2942]"
            />
          </div>
          <div>
            <label htmlFor="new-role" className="block text-xs font-medium text-slate-700 mb-1">
              سطح دسترسی
            </label>
            <select
              id="new-role"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#0F2942]"
            >
              {USER_ROLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.selectLabel}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-slate-100">
          {USER_ROLE_OPTIONS.map((option) => (
            <div key={option.value} className="space-y-1">
              <div className="text-xs font-bold text-slate-900">{option.label}</div>
              <p className="text-xs text-slate-500 leading-5">{option.summary}</p>
            </div>
          ))}
        </div>

        {formError && (
          <div className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}
        {formSuccess && (
          <div className="flex items-center gap-2 rounded-xl bg-[#F4FAF8] border border-[#0D7A5F]/20 px-3.5 py-2.5 text-xs text-[#0D7A5F]">
            <Check className="w-4 h-4 shrink-0" />
            <span>{formSuccess}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[44px] px-5 rounded-xl bg-[#0F2942] text-white text-sm font-semibold hover:bg-[#163B5E] disabled:opacity-50 inline-flex items-center gap-2"
        >
          <UserPlus className="w-4 h-4" />
          <span>{submitting ? 'در حال ثبت...' : 'افزودن کاربر'}</span>
        </button>
      </form>

      {/* Users list */}
      <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-bold text-slate-900">
              کاربران ثبت‌شده ({formatFaNumber(users.length)})
            </h3>
          </div>
        </div>

        {actionError && (
          <div className="mx-4 mt-3 flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </div>
        )}

        {loading && users.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">در حال بارگذاری...</div>
        ) : users.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            هنوز کاربر دیگری ایجاد نشده است. از فرم بالا برای ساخت حساب انبارداران استفاده کنید.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {users.map((u) => {
              const isSelf = u.id === currentUser.id;
              return (
                <div key={u.id} className="p-4 sm:px-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900">
                        {u.displayName}
                        {isSelf && <span className="text-xs font-normal text-slate-500 ms-1.5">(شما)</span>}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        <span className="font-mono text-slate-700">{u.username}</span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="text-slate-700 font-medium">{getRoleLabel(u.role)}</span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className={u.active ? 'text-[#0D7A5F] font-medium' : 'text-red-700 font-medium'}>
                          {u.active ? 'فعال' : 'غیرفعال'}
                        </span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span>{formatFaDateTime(u.createdAt)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!isSelf && (
                        <select
                          aria-label={`سطح دسترسی ${u.displayName}`}
                          value={u.role}
                          onChange={(e) => {
                            const nextRole = e.target.value as UserRole;
                            setActionError(null);
                            void onUpdateUser(u.id, { role: nextRole }).catch((err) =>
                              setActionError(err instanceof Error ? err.message : 'خطا در تغییر سطح دسترسی'),
                            );
                          }}
                          className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:border-[#0F2942]"
                        >
                          {USER_ROLE_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setActionError(null);
                          setResetId(resetId === u.id ? null : u.id);
                          setResetPass('');
                        }}
                        className="min-h-[38px] px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>تغییر رمز</span>
                      </button>

                      {!isSelf && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setActionError(null);
                              void onUpdateUser(u.id, { active: !u.active }).catch((err) =>
                                setActionError(err instanceof Error ? err.message : 'خطا در تغییر وضعیت'),
                              );
                            }}
                            className="min-h-[38px] px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            {u.active ? 'غیرفعال کردن' : 'فعال کردن'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(deleteConfirmId === u.id ? null : u.id)}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-red-200 text-red-700 hover:bg-red-50"
                            aria-label={`حذف ${u.displayName}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {resetId === u.id && (
                    <div className="flex flex-col sm:flex-row gap-2 bg-slate-50 p-3 rounded-xl">
                      <input
                        type="password"
                        dir="ltr"
                        value={resetPass}
                        onChange={(e) => setResetPass(e.target.value)}
                        placeholder="رمز عبور جدید (حداقل ۶ کاراکتر)"
                        className="flex-1 min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-left"
                      />
                      <button
                        type="button"
                        onClick={() => void handleResetPassword(u.id)}
                        className="min-h-[40px] px-4 rounded-lg bg-[#0F2942] text-white text-xs font-semibold"
                      >
                        ذخیره رمز
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResetId(null);
                          setResetPass('');
                        }}
                        className="min-h-[40px] px-3 rounded-lg text-xs text-slate-600 hover:bg-white"
                      >
                        انصراف
                      </button>
                    </div>
                  )}

                  {deleteConfirmId === u.id && (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs">
                      <span className="text-red-800 font-medium">
                        حساب کاربری «{u.displayName}» حذف شود؟
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setActionError(null);
                            setDeleteConfirmId(null);
                            void onDeleteUser(u.id).catch((err) =>
                              setActionError(err instanceof Error ? err.message : 'خطا در حذف کاربر'),
                            );
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-red-600 text-white font-semibold hover:bg-red-700"
                        >
                          بله، حذف شود
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(null)}
                          className="min-h-[34px] px-2.5 rounded-lg text-slate-700 hover:bg-white"
                        >
                          انصراف
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
