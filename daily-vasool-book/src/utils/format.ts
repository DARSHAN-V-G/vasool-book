import { getTranslations } from '../i18n';
import { AppLanguage, WeekdayIndex } from '../types/domain';

export const WEEKDAY_INDICES: WeekdayIndex[] = [0, 1, 2, 3, 4, 5, 6];

export function getWeekdayName(
  index: WeekdayIndex,
  language: AppLanguage = 'en',
  short = false
): string {
  const dict = getTranslations(language);
  const arr = short ? dict.weekdays.short : dict.weekdays.full;
  return arr[index] ?? arr[0];
}

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function formatCurrency(amount: number, symbol = '₹'): string {
  const rounded = roundMoney(amount);
  const abs = Math.abs(rounded);
  const sign = rounded < 0 ? '-' : '';
  const hasDecimals = Math.abs(abs - Math.round(abs)) > 0.001;
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${sign}${symbol}${formatted}`;
}

export function toIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDaysIso(isoDate: string, days: number): string {
  const dt = parseIsoDate(isoDate);
  dt.setDate(dt.getDate() + days);
  return toIsoDate(dt);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = parseIsoDate(fromIso).getTime();
  const b = parseIsoDate(toIso).getTime();
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

export function getWeekdayFromIso(isoDate: string): WeekdayIndex {
  return parseIsoDate(isoDate).getDay() as WeekdayIndex;
}

export function getMostRecentWeekdayIso(
  targetDay: WeekdayIndex,
  referenceIso: string = toIsoDate()
): string {
  const refDow = getWeekdayFromIso(referenceIso);
  const delta = (refDow - targetDay + 7) % 7;
  return addDaysIso(referenceIso, -delta);
}

export function formatDisplayDate(
  isoDate: string,
  _language: AppLanguage = 'en'
): string {
  if (!isoDate) return '';
  return isoToDmy(isoDate, '/');
}

export function formatTimestampDate(value: string | null | undefined): string {
  if (!value) return '';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return isoToDmy(toIsoDate(dt), '/');
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function isoToDmy(isoDate: string, separator = '/'): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}${separator}${m}${separator}${y.slice(-2)}`;
}

export function dmyToIso(dmyDate: string): string | null {
  const match = dmyDate.trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})$/);
  if (!match) return null;
  const d = Number(match[1]);
  const m = Number(match[2]);
  const rawYear = match[3];
  const y = rawYear.length === 2 ? 2000 + Number(rawYear) : Number(rawYear);
  const dt = new Date(y, m - 1, d);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function toTimeString(date: Date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function isValidTimeString(value: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(value)) return false;
  const [h, m] = value.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

export function time24To12Parts(time24: string): {
  time12: string;
  period: 'AM' | 'PM';
} {
  if (!isValidTimeString(time24)) {
    return { time12: '12:00', period: 'PM' };
  }
  const [h, m] = time24.split(':').map(Number);
  const period: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return {
    time12: `${String(hour12).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
    period,
  };
}

export function time12To24(
  time12: string,
  period: 'AM' | 'PM'
): string | null {
  const match = time12.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h12 = Number(match[1]);
  const m = Number(match[2]);
  if (h12 < 1 || h12 > 12 || m < 0 || m > 59) return null;

  let h24 = h12 % 12;
  if (period === 'PM') {
    h24 += 12;
  }
  return `${String(h24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDisplayTime(timeStr: string): string {
  if (!isValidTimeString(timeStr)) return '';
  const [h, m] = timeStr.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatBorrowerDisplayName(borrower: {
  name: string;
  secondName?: string | null;
}): string {
  const first = (borrower.name || '').trim();
  const second = (borrower.secondName || '').trim();
  return second ? `${first} & ${second}` : first;
}

export function parsePhoneNumbers(raw: string | null | undefined): string[] {
  const text = (raw || '').trim();
  if (!text) return [];
  let items: string[] = [];
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        items = parsed.map((v) => String(v ?? '').trim());
      }
    } catch {
      items = text.split(/[,;\n]+/).map((s) => s.trim());
    }
  } else {
    items = text.split(/[,;\n]+/).map((s) => s.trim());
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    if (!item || seen.has(item)) continue;
    seen.add(item);
    result.push(item);
  }
  return result;
}

export function serializePhoneNumbers(list: string[]): string {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of list) {
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    cleaned.push(trimmed);
  }
  return cleaned.join(', ');
}

export function formatCollectionSchedule(
  excludedDays: WeekdayIndex[] | null | undefined,
  defaultExcludedDays: WeekdayIndex[],
  language: AppLanguage = 'en',
  showDefaultPrefix = false
): string {
  const dict = getTranslations(language);
  const isInherited = excludedDays === null || excludedDays === undefined;
  const effective = isInherited ? defaultExcludedDays : excludedDays;

  let baseLabel: string;
  if (!effective || effective.length === 0) {
    baseLabel = dict.borrowers.scheduleAllDays;
  } else if (effective.length === 1 && effective[0] === 0) {
    baseLabel = dict.borrowers.scheduleExcludeSun;
  } else {
    const dayNames = effective.map((d) => getWeekdayName(d, language, true)).join(', ');
    baseLabel = dict.borrowers.scheduleCustomPrefix.replace('{days}', dayNames);
  }

  if (showDefaultPrefix && isInherited) {
    return dict.borrowers.scheduleFollowDefault.replace('{desc}', baseLabel);
  }
  return baseLabel;
}

export function formatDisplayUserName(
  name?: string | null,
  email?: string | null
): string {
  const cleanName = (name || '').trim();
  if (cleanName) return cleanName;

  const localPart = (email || '').trim().split('@')[0] || '';
  if (!localPart) return 'Daily Vasool User';

  const words = localPart
    .split(/[._-]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());

  return words.length > 0 ? words.join(' ') : 'Daily Vasool User';
}

export function getUserInitials(displayName: string): string {
  const words = (displayName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'U';
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return (words[0].charAt(0) + words[words.length - 1].charAt(0)).toUpperCase();
}
