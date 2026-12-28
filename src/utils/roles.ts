import type { UserRole } from '../types.ts';

export const USER_ROLE_OPTIONS: {
  value: UserRole;
  label: string;
  selectLabel: string;
  summary: string;
}[] = [
  {
    value: 'warehouse_keeper',
    label: 'انباردار',
    selectLabel: 'انباردار (ثبت و ارسال ضایعات)',
    summary: 'مشاهده بسته‌های ارجاع‌شده، ثبت مقادیر سالم و آسیب‌دیده و ارسال حواله',
  },
  {
    value: 'kardex_officer',
    label: 'مسئول کاردکس',
    selectLabel: 'مسئول کاردکس (تبادل داده و تایید)',
    summary: 'ایمپورت اکسل، ارسال بسته برای انبارداران، تایید یا بازگشت اصلاح و خروجی گزارش',
  },
  {
    value: 'super_admin',
    label: 'سوپر ادمین',
    selectLabel: 'سوپر ادمین (دسترسی کامل)',
    summary: 'دسترسی کامل به کاردکس، مدیریت کاربران، تغییر نقش‌ها و تنظیمات سیستم',
  },
];

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'super_admin':
      return 'سوپر ادمین';
    case 'kardex_officer':
      return 'مسئول کاردکس';
    case 'warehouse_keeper':
      return 'انباردار';
  }
}

export function getRoleSummary(role: UserRole): string {
  const found = USER_ROLE_OPTIONS.find((item) => item.value === role);
  return found?.summary ?? '';
}

export function canManageKardex(role: UserRole | undefined): boolean {
  return role === 'kardex_officer' || role === 'super_admin';
}

export function canManageUsers(role: UserRole | undefined): boolean {
  return role === 'super_admin';
}
