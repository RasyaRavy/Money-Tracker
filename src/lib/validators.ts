import type { CategoryIconName } from "@/lib/types";

export const MAX_AMOUNT_IDR = 999_999_999_999; // Rp 999,999,999,999 (~Rp 1 Triliun)
export const MAX_IMPORT_CSV_ROWS = 1000;

const ALLOWED_ICONS = new Set<CategoryIconName>([
  "Wallet",
  "Briefcase",
  "TrendingUp",
  "Gift",
  "Coins",
  "Utensils",
  "Car",
  "Zap",
  "ShoppingBag",
  "Film",
  "HeartPulse",
  "GraduationCap",
  "Home",
  "Smartphone",
  "Coffee",
  "Plane",
  "Wrench",
  "CircleEllipsis",
]);

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export function isValidCategoryIcon(icon: string): icon is CategoryIconName {
  return ALLOWED_ICONS.has(icon as CategoryIconName);
}

export function sanitizeCategoryIcon(icon: unknown): CategoryIconName {
  const str = String(icon ?? "");
  return isValidCategoryIcon(str) ? str : "CircleEllipsis";
}

export function isValidHexColor(color: string): boolean {
  return HEX_COLOR_REGEX.test(color);
}

export function sanitizeHexColor(color: unknown, fallback = "#64748b"): string {
  const str = String(color ?? "").trim();
  return isValidHexColor(str) ? str.toLowerCase() : fallback;
}

export function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [yStr, mStr, dStr] = dateStr.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidYearMonth(monthStr: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) return false;
  const [yStr, mStr] = monthStr.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  return y >= 1970 && y <= 2100 && m >= 1 && m <= 12;
}

export function isValidAmount(amount: number): boolean {
  return (
    Number.isFinite(amount) &&
    Number.isInteger(amount) &&
    amount > 0 &&
    amount <= MAX_AMOUNT_IDR
  );
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 8) {
    return "Kata sandi minimal 8 karakter.";
  }
  if (password.length > 72) {
    return "Kata sandi maksimal 72 karakter.";
  }
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return "Kata sandi harus mengandung kombinasi huruf dan angka.";
  }
  return null;
}
