import { formatMoney } from "./money";
import {
  addMonthsToYearMonth,
  daysInMonth,
  diffDays,
  todayInYangon,
  toIsoDate,
} from "./payday";
import type { CurrencyCode, Reminder, ReminderRepeat } from "./types";

export type ReminderStatus = "overdue" | "today" | "upcoming" | "done";

export interface ReminderOccurrence {
  reminder: Reminder;
  /** Next open ISO YYYY-MM-DD due date (or anchor date if one-time & done) */
  dueDate: string;
  /** Cycle identifier that clicking Done will complete ("YYYY-MM", "YYYY", or "once") */
  cycleKey: string;
  daysUntil: number;
  status: ReminderStatus;
}

function clampDateInMonth(year: number, month: number, targetDay: number): string {
  const maxDay = daysInMonth(year, month);
  const clamped = Math.min(Math.max(1, targetDay), maxDay);
  return toIsoDate(year, month, clamped);
}

/**
 * Computes the next open occurrence of a reminder relative to [today] (Asia/Yangon).
 * - Uncompleted past occurrences stay "overdue" until marked Done.
 * - Completing a monthly or yearly occurrence advances immediately to the next cycle.
 * - Completing a one-time occurrence marks it "done".
 */
export function computeReminderOccurrence(
  reminder: Reminder,
  today: string = todayInYangon(),
): ReminderOccurrence {
  const [anchorYear, anchorMonth, anchorDay] = reminder.dueDate
    .split("-")
    .map(Number);

  if (reminder.repeat === "once") {
    const isDone = reminder.lastCompletedCycle === "once";
    const daysUntil = diffDays(today, reminder.dueDate);
    const status: ReminderStatus = isDone
      ? "done"
      : daysUntil < 0
        ? "overdue"
        : daysUntil === 0
          ? "today"
          : "upcoming";

    return {
      reminder,
      dueDate: reminder.dueDate,
      cycleKey: "once",
      daysUntil,
      status,
    };
  }

  if (reminder.repeat === "monthly") {
    let year = anchorYear;
    let month = anchorMonth;

    if (
      reminder.lastCompletedCycle &&
      /^\d{4}-\d{2}$/.test(reminder.lastCompletedCycle)
    ) {
      const [doneYear, doneMonth] = reminder.lastCompletedCycle
        .split("-")
        .map(Number);
      const nextYm = addMonthsToYearMonth(doneYear, doneMonth, 1);
      year = nextYm.year;
      month = nextYm.month;
    }

    const dueDate = clampDateInMonth(year, month, anchorDay);
    const cycleKey = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
    const daysUntil = diffDays(today, dueDate);
    const status: ReminderStatus =
      daysUntil < 0 ? "overdue" : daysUntil === 0 ? "today" : "upcoming";

    return {
      reminder,
      dueDate,
      cycleKey,
      daysUntil,
      status,
    };
  }

  // yearly
  let year = anchorYear;
  if (reminder.lastCompletedCycle && /^\d{4}$/.test(reminder.lastCompletedCycle)) {
    year = Number(reminder.lastCompletedCycle) + 1;
  }

  const dueDate = clampDateInMonth(year, anchorMonth, anchorDay);
  const cycleKey = String(year).padStart(4, "0");
  const daysUntil = diffDays(today, dueDate);
  const status: ReminderStatus =
    daysUntil < 0 ? "overdue" : daysUntil === 0 ? "today" : "upcoming";

  return {
    reminder,
    dueDate,
    cycleKey,
    daysUntil,
    status,
  };
}

/**
 * Returns true ONLY when this reminder has an uncompleted occurrence due
 * strictly on [today]. Used by the daily Cloudflare Cron so notifications
 * never fire on empty days.
 */
export function isDueTodayForPush(
  reminder: Reminder,
  today: string = todayInYangon(),
): boolean {
  if (reminder.deletedAt != null) return false;
  const occ = computeReminderOccurrence(reminder, today);
  return occ.status === "today";
}

export function sortOccurrences(
  occurrences: ReminderOccurrence[],
): ReminderOccurrence[] {
  const rank: Record<ReminderStatus, number> = {
    overdue: 0,
    today: 1,
    upcoming: 2,
    done: 3,
  };

  return [...occurrences].sort((a, b) => {
    if (rank[a.status] !== rank[b.status]) {
      return rank[a.status] - rank[b.status];
    }
    if (a.status === "done" && b.status === "done") {
      return (b.reminder.lastCompletedAt ?? 0) - (a.reminder.lastCompletedAt ?? 0);
    }
    if (a.dueDate !== b.dueDate) {
      return a.dueDate.localeCompare(b.dueDate);
    }
    return a.reminder.title.localeCompare(b.reminder.title);
  });
}

export function computeInitialMonthlyDueDate(
  dayOfMonth: number,
  today: string = todayInYangon(),
  includeCurrentMonthIfPassed = false,
): string {
  const [y, m] = today.split("-").map(Number);
  const thisMonthDate = clampDateInMonth(y, m, dayOfMonth);
  if (thisMonthDate >= today || includeCurrentMonthIfPassed) {
    return thisMonthDate;
  }
  const nextYm = addMonthsToYearMonth(y, m, 1);
  return clampDateInMonth(nextYm.year, nextYm.month, dayOfMonth);
}

export function computeInitialYearlyDueDate(
  month: number,
  dayOfMonth: number,
  today: string = todayInYangon(),
  includeCurrentYearIfPassed = false,
): string {
  const year = Number(today.slice(0, 4));
  const thisYearDate = clampDateInMonth(year, month, dayOfMonth);
  if (thisYearDate >= today || includeCurrentYearIfPassed) {
    return thisYearDate;
  }
  return clampDateInMonth(year + 1, month, dayOfMonth);
}

export function repeatLabel(repeat: ReminderRepeat): string {
  if (repeat === "monthly") return "Monthly";
  if (repeat === "yearly") return "Yearly";
  return "Once";
}

export function buildDueTodayPushMessage(
  dueToday: Reminder[],
  roomName: string,
  currency: CurrencyCode,
): { title: string; body: string } | null {
  if (dueToday.length === 0) return null;

  if (dueToday.length === 1) {
    const item = dueToday[0];
    const amountPart =
      item.amount && item.amount > 0
        ? ` • ${formatMoney(item.amount, currency)}`
        : "";
    return {
      title: item.title,
      body: `Due today${amountPart} • ${roomName}`,
    };
  }

  const names = dueToday.map((r) => r.title).join(", ");
  return {
    title: `${dueToday.length} events due today`,
    body: `${names} • ${roomName}`,
  };
}
