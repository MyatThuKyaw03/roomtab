import type { PaydaySettings } from "./types";

export const YANGON_TIMEZONE = "Asia/Yangon";

export const DEFAULT_PAYDAY_SETTINGS: PaydaySettings = {
  paydayDay: 26,
  isLastDayOfMonth: false,
  shiftRule: "backward",
  skipWeekends: true,
  skipPublicHolidays: true,
};

export interface ShiftReason {
  date: string;
  isWeekend: boolean;
  holidayName: string | null;
}

export interface PaydayInfo {
  /** YYYY-MM */
  yearMonth: string;
  /** YYYY-MM-DD */
  nominalDate: string;
  /** YYYY-MM-DD */
  adjustedDate: string;
  isShifted: boolean;
  dayDelta: number;
  shiftReasons: ShiftReason[];
}

export interface PaydayCountdown {
  today: string;
  payday: PaydayInfo;
  daysRemaining: number;
  isPaydayToday: boolean;
}

export interface WeekdayHolidayItem {
  date: string;
  name: string;
}

const MAX_SHIFT_STEPS = 31;

export function todayInYangon(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: YANGON_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function toIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function addDays(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function diffDays(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

/** 0 = Sunday, 6 = Saturday */
export function dayOfWeekUtc(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isWeekendIso(isoDate: string): boolean {
  const dow = dayOfWeekUtc(isoDate);
  return dow === 0 || dow === 6;
}

export function addMonthsToYearMonth(
  year: number,
  month: number,
  offset: number,
): { year: number; month: number } {
  const total = year * 12 + (month - 1) + offset;
  const newYear = Math.floor(total / 12);
  const newMonth = ((total % 12) + 12) % 12 + 1;
  return { year: newYear, month: newMonth };
}

export function calculatePaydayForMonth(
  year: number,
  month: number,
  holidays: Record<string, string>,
  settings: PaydaySettings = DEFAULT_PAYDAY_SETTINGS,
): PaydayInfo {
  const maxDay = daysInMonth(year, month);
  const targetDay = settings.isLastDayOfMonth
    ? maxDay
    : Math.min(Math.max(1, Math.round(settings.paydayDay)), maxDay);

  const nominalDate = toIsoDate(year, month, targetDay);
  const yearMonth = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;

  if (settings.shiftRule === "none") {
    return {
      yearMonth,
      nominalDate,
      adjustedDate: nominalDate,
      isShifted: false,
      dayDelta: 0,
      shiftReasons: [],
    };
  }

  const step = settings.shiftRule === "forward" ? 1 : -1;
  let cursor = nominalDate;
  const reasons: ShiftReason[] = [];
  let steps = 0;

  while (steps < MAX_SHIFT_STEPS) {
    const weekendTriggered = settings.skipWeekends && isWeekendIso(cursor);
    const holidayName = settings.skipPublicHolidays
      ? (holidays[cursor] ?? null)
      : null;

    if (!weekendTriggered && !holidayName) break;

    reasons.push({
      date: cursor,
      isWeekend: weekendTriggered,
      holidayName,
    });
    cursor = addDays(cursor, step);
    steps += 1;
  }

  const dayDelta = diffDays(nominalDate, cursor);
  return {
    yearMonth,
    nominalDate,
    adjustedDate: cursor,
    isShifted: cursor !== nominalDate,
    dayDelta,
    shiftReasons: reasons,
  };
}

export function getNextPayday(
  holidays: Record<string, string>,
  settings: PaydaySettings = DEFAULT_PAYDAY_SETTINGS,
  today: string = todayInYangon(),
): PaydayCountdown {
  const [y, m] = today.split("-").map(Number);
  const candidates = [-1, 0, 1, 2].map((offset) => {
    const ym = addMonthsToYearMonth(y, m, offset);
    return calculatePaydayForMonth(ym.year, ym.month, holidays, settings);
  });

  const upcoming = candidates
    .filter((c) => c.adjustedDate >= today)
    .sort((a, b) => a.adjustedDate.localeCompare(b.adjustedDate));

  const target = upcoming[0] ?? candidates[2];
  const daysRemaining = diffDays(today, target.adjustedDate);

  return {
    today,
    payday: target,
    daysRemaining,
    isPaydayToday: daysRemaining === 0,
  };
}

export function getUpcomingPaydays(
  count: number,
  holidays: Record<string, string>,
  settings: PaydaySettings = DEFAULT_PAYDAY_SETTINGS,
  today: string = todayInYangon(),
): PaydayInfo[] {
  if (count <= 0) return [];
  const next = getNextPayday(holidays, settings, today);
  const [startYear, startMonth] = next.payday.yearMonth.split("-").map(Number);
  return Array.from({ length: count }, (_, idx) => {
    const ym = addMonthsToYearMonth(startYear, startMonth, idx);
    return calculatePaydayForMonth(ym.year, ym.month, holidays, settings);
  });
}

export function getPaydaysForYear(
  year: number,
  holidays: Record<string, string>,
  settings: PaydaySettings = DEFAULT_PAYDAY_SETTINGS,
): PaydayInfo[] {
  return Array.from({ length: 12 }, (_, idx) =>
    calculatePaydayForMonth(year, idx + 1, holidays, settings),
  );
}

/**
 * Returns all Myanmar public holidays for a given year excluding
 * Saturdays and Sundays, sorted chronologically.
 */
export function getWeekdayHolidaysForYear(
  holidays: Record<string, string>,
  year: number,
): WeekdayHolidayItem[] {
  const prefix = `${year}-`;
  return Object.entries(holidays)
    .filter(([date]) => date.startsWith(prefix) && !isWeekendIso(date))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, name]) => ({ date, name }));
}

export function conciseShiftSummary(payday: PaydayInfo): string {
  if (!payday.isShifted) return "";
  const causes: string[] = [];
  for (const r of payday.shiftReasons) {
    if (r.holidayName && !causes.includes(r.holidayName)) {
      causes.push(r.holidayName);
    }
    if (r.isWeekend && !causes.includes("Weekend")) {
      causes.push("Weekend");
    }
  }
  return causes.join(" • ");
}

export function formatIsoDateShort(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).format(dt);
}

export function formatIsoDateMedium(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(dt);
}

export function formatIsoWeekdayShort(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
  }).format(dt);
}

export function formatIsoMonthShort(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
  })
    .format(dt)
    .toUpperCase();
}

export function formatOrdinal(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  const last = day % 10;
  if (last === 1) return `${day}st`;
  if (last === 2) return `${day}nd`;
  if (last === 3) return `${day}rd`;
  return `${day}th`;
}
