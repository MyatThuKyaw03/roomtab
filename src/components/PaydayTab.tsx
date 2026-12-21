import { useMemo, useState } from "react";
import { RefreshCw, SlidersHorizontal, X } from "lucide-react";
import {
  conciseShiftSummary,
  diffDays,
  formatIsoDateMedium,
  formatIsoDateShort,
  formatIsoMonthShort,
  formatIsoWeekdayShort,
  formatOrdinal,
  getNextPayday,
  getPaydaysForYear,
  getUpcomingPaydays,
  getWeekdayHolidaysForYear,
  todayInYangon,
} from "../shared/payday";
import type { PaydaySettings, ShiftRule } from "../shared/types";
import type { LocalHolidayCache } from "../lib/db";

interface PaydayTabProps {
  settings: PaydaySettings;
  holidayCache: LocalHolidayCache;
  isSyncingHolidays: boolean;
  onSyncHolidays: () => void;
  onUpdateSettings: (updater: (prev: PaydaySettings) => PaydaySettings) => void;
}

export function PaydayTab({
  settings,
  holidayCache,
  isSyncingHolidays,
  onSyncHolidays,
  onUpdateSettings,
}: PaydayTabProps) {
  const today = todayInYangon();
  const currentYear = Number(today.slice(0, 4));

  const [subTab, setSubTab] = useState<"paydays" | "holidays">("paydays");
  const [paydayRange, setPaydayRange] = useState<"12m" | number>("12m");
  const [holidayYear, setHolidayYear] = useState<number>(currentYear);
  const [showSettings, setShowSettings] = useState(false);

  const holidays = holidayCache.holidays;

  const coveredYears = useMemo(() => {
    const set = new Set<number>([currentYear, currentYear + 1]);
    for (const date of Object.keys(holidays)) {
      const yr = Number(date.slice(0, 4));
      if (yr >= currentYear) set.add(yr);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [holidays, currentYear]);

  const paydayYears = useMemo(() => {
    const maxY = Math.max(currentYear + 2, coveredYears[coveredYears.length - 1] ?? currentYear + 1);
    const out: number[] = [];
    for (let y = currentYear; y <= maxY; y++) out.push(y);
    return out;
  }, [currentYear, coveredYears]);

  const countdown = useMemo(
    () => getNextPayday(holidays, settings, today),
    [holidays, settings, today],
  );

  const paydayList = useMemo(
    () =>
      paydayRange === "12m"
        ? getUpcomingPaydays(12, holidays, settings, today)
        : getPaydaysForYear(paydayRange, holidays, settings),
    [paydayRange, holidays, settings, today],
  );

  const weekdayHolidays = useMemo(
    () => getWeekdayHolidaysForYear(holidays, holidayYear),
    [holidays, holidayYear],
  );

  const syncLabel = holidayCache.syncedAt
    ? `Synced ${new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Yangon",
        month: "short",
        day: "numeric",
      }).format(new Date(holidayCache.syncedAt))}`
    : "Offline holidays";

  return (
    <div className="space-y-4 pb-24">
      {/* Compact Hero */}
      <section
        className={`rounded-3xl p-5 border ${
          countdown.isPaydayToday
            ? "bg-brand text-brand-on border-brand"
            : "bg-card border-border"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            {countdown.isPaydayToday ? (
              <>
                <div className="text-3xl font-extrabold tracking-wide">PAYDAY</div>
                <div className="text-sm font-medium mt-0.5 opacity-85">
                  Today • {formatIsoDateMedium(countdown.payday.adjustedDate)}
                </div>
              </>
            ) : (
              <div className="flex items-baseline gap-2.5">
                <span className="text-5xl font-bold text-ink tabular-nums">
                  {countdown.daysRemaining}
                </span>
                <div>
                  <div className="text-base font-semibold">
                    {countdown.daysRemaining === 1 ? "day" : "days"}
                  </div>
                  <div className="text-xs text-muted">
                    {formatIsoDateMedium(countdown.payday.adjustedDate)}
                  </div>
                </div>
              </div>
            )}

            {countdown.payday.isShifted && (
              <div className="mt-2.5 text-xs font-medium text-accent">
                From {formatIsoDateShort(countdown.payday.nominalDate)} •{" "}
                {conciseShiftSummary(countdown.payday)}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onSyncHolidays}
              disabled={isSyncingHolidays}
              aria-label="Sync holidays"
              className="w-9 h-9 rounded-xl bg-subtle text-ink flex items-center justify-center disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 ${isSyncingHolidays ? "animate-spin" : ""}`}
              />
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              aria-label="Payday settings"
              className="w-9 h-9 rounded-xl bg-subtle text-ink flex items-center justify-center"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="mt-3 text-[11px] text-muted">{syncLabel}</div>
      </section>

      {/* Paydays | Holidays Toggle */}
      <div className="grid grid-cols-2 p-1 rounded-2xl bg-subtle">
        <button
          type="button"
          onClick={() => setSubTab("paydays")}
          className={`py-2 text-xs font-semibold rounded-xl transition ${
            subTab === "paydays"
              ? "bg-card text-ink shadow-xs"
              : "text-muted hover:text-ink"
          }`}
        >
          Paydays
        </button>
        <button
          type="button"
          onClick={() => setSubTab("holidays")}
          className={`py-2 text-xs font-semibold rounded-xl transition ${
            subTab === "holidays"
              ? "bg-card text-ink shadow-xs"
              : "text-muted hover:text-ink"
          }`}
        >
          Holidays
        </button>
      </div>

      {subTab === "paydays" ? (
        <>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setPaydayRange("12m")}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition ${
                paydayRange === "12m"
                  ? "bg-brand text-brand-on"
                  : "bg-subtle text-muted hover:text-ink"
              }`}
            >
              Next 12M
            </button>
            {paydayYears.map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => setPaydayRange(y)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition ${
                  paydayRange === y
                    ? "bg-brand text-brand-on"
                    : "bg-subtle text-muted hover:text-ink"
                }`}
              >
                {y}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            {paydayList.map((p) => {
              const daysAway = diffDays(today, p.adjustedDate);
              const badge =
                p.dayDelta > 0
                  ? `+${p.dayDelta}d`
                  : p.dayDelta < 0
                    ? `${p.dayDelta}d`
                    : "";
              const dayNum = Number(p.adjustedDate.slice(8, 10));

              return (
                <div
                  key={p.yearMonth}
                  className={`rounded-2xl px-3 py-2.5 flex items-center gap-3 border ${
                    p.isShifted
                      ? "bg-accent-soft/40 border-accent/25"
                      : "bg-card border-border"
                  }`}
                >
                  <div
                    className={`w-11 h-11 rounded-xl flex flex-col items-center justify-center shrink-0 ${
                      p.isShifted
                        ? "bg-accent-soft text-accent"
                        : "bg-subtle text-ink"
                    }`}
                  >
                    <span className="text-[10px] font-bold leading-none">
                      {formatIsoMonthShort(p.adjustedDate)}
                    </span>
                    <span className="text-base font-bold leading-tight">
                      {dayNum}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold truncate">
                        {formatIsoDateMedium(p.adjustedDate)}
                      </span>
                      {p.isShifted && (
                        <span className="px-1.5 py-0.5 rounded-full bg-accent text-white text-[10px] font-bold shrink-0">
                          {badge}
                        </span>
                      )}
                    </div>
                    {p.isShifted && (
                      <div className="text-xs text-accent truncate">
                        From {formatIsoDateShort(p.nominalDate)} •{" "}
                        {conciseShiftSummary(p)}
                      </div>
                    )}
                  </div>

                  <span
                    className={`text-xs font-semibold tabular-nums shrink-0 ${
                      daysAway === 0
                        ? "text-ink font-bold"
                        : daysAway < 0
                          ? "text-muted/50"
                          : "text-muted"
                    }`}
                  >
                    {daysAway < 0 ? "—" : daysAway === 0 ? "Today" : `${daysAway}d`}
                  </span>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {coveredYears.map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => setHolidayYear(y)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition ${
                    holidayYear === y
                      ? "bg-brand text-brand-on"
                      : "bg-subtle text-muted hover:text-ink"
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
            <span className="text-xs font-medium text-muted shrink-0">
              {weekdayHolidays.length} Mon–Fri
            </span>
          </div>

          {weekdayHolidays.length === 0 ? (
            <div className="bg-card border border-border rounded-2xl p-6 text-center space-y-2">
              <div className="text-sm text-muted">
                No holidays for {holidayYear}
              </div>
              <button
                type="button"
                onClick={onSyncHolidays}
                className="px-4 py-1.5 rounded-xl bg-subtle text-ink text-xs font-semibold"
              >
                Sync
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {weekdayHolidays.map((h) => {
                const isPast = h.date < today;
                const dayNum = Number(h.date.slice(8, 10));
                return (
                  <div
                    key={h.date}
                    className={`bg-card border border-border rounded-2xl px-3 py-2.5 flex items-center gap-3 ${
                      isPast ? "opacity-60" : ""
                    }`}
                  >
                    <div className="w-11 h-11 rounded-xl bg-subtle flex flex-col items-center justify-center shrink-0">
                      <span className="text-[10px] font-bold leading-none text-muted">
                        {formatIsoMonthShort(h.date)}
                      </span>
                      <span className="text-base font-bold leading-tight">
                        {dayNum}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1 text-sm font-medium leading-snug">
                      {h.name}
                    </div>
                    <span className="text-xs font-semibold text-muted shrink-0">
                      {formatIsoWeekdayShort(h.date)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Payday Rules Sheet */}
      {showSettings && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="w-full max-w-md bg-card rounded-t-3xl p-5 space-y-5 safe-bottom max-h-[85dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Payday Settings</h3>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="w-8 h-8 rounded-full bg-subtle flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Payday Day */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-muted uppercase tracking-wider">
                  Payday Day
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-subtle text-ink text-xs font-bold">
                  {settings.isLastDayOfMonth
                    ? "Last day"
                    : formatOrdinal(settings.paydayDay)}
                </span>
              </div>

              <label className="flex items-center justify-between py-1 cursor-pointer">
                <span className="text-sm font-medium">Last day of month</span>
                <input
                  type="checkbox"
                  checked={settings.isLastDayOfMonth}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      isLastDayOfMonth: e.target.checked,
                    }))
                  }
                  className="w-5 h-5 accent-brand"
                />
              </label>

              <div
                className={`grid grid-cols-7 gap-1.5 ${
                  settings.isLastDayOfMonth ? "opacity-35 pointer-events-none" : ""
                }`}
              >
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => {
                  const selected = !settings.isLastDayOfMonth && settings.paydayDay === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          paydayDay: d,
                          isLastDayOfMonth: false,
                        }))
                      }
                      className={`h-9 rounded-full text-xs font-semibold transition ${
                        selected
                          ? "bg-brand text-brand-on"
                          : "bg-subtle text-ink hover:opacity-80"
                      }`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Shift Rule */}
            <div className="space-y-2.5">
              <span className="text-xs font-semibold text-muted uppercase tracking-wider">
                Shift Rule
              </span>
              <div className="grid grid-cols-3 p-1 rounded-2xl bg-subtle">
                {(
                  [
                    ["backward", "Backward"],
                    ["forward", "Forward"],
                    ["none", "None"],
                  ] as Array<[ShiftRule, string]>
                ).map(([rule, label]) => (
                  <button
                    key={rule}
                    type="button"
                    onClick={() =>
                      onUpdateSettings((prev) => ({ ...prev, shiftRule: rule }))
                    }
                    className={`py-2 text-xs font-semibold rounded-xl transition ${
                      settings.shiftRule === rule
                        ? "bg-card text-ink shadow-xs"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Skip Days */}
            <div
              className={`space-y-2 ${
                settings.shiftRule === "none" ? "opacity-40 pointer-events-none" : ""
              }`}
            >
              <span className="text-xs font-semibold text-muted uppercase tracking-wider">
                Skip Days
              </span>
              <label className="flex items-center justify-between py-1.5 cursor-pointer">
                <span className="text-sm font-medium">Weekends (Sat & Sun)</span>
                <input
                  type="checkbox"
                  checked={settings.skipWeekends}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      skipWeekends: e.target.checked,
                    }))
                  }
                  className="w-5 h-5 accent-brand"
                />
              </label>
              <label className="flex items-center justify-between py-1.5 cursor-pointer">
                <span className="text-sm font-medium">Public Holidays</span>
                <input
                  type="checkbox"
                  checked={settings.skipPublicHolidays}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      skipPublicHolidays: e.target.checked,
                    }))
                  }
                  className="w-5 h-5 accent-brand"
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
