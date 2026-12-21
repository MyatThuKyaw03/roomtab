import { useMemo, useState } from "react";
import { Trash2, X } from "lucide-react";
import { minorToInputString, parseMoneyInput } from "../shared/money";
import {
  daysInMonth,
  formatIsoDateMedium,
  formatIsoDateShort,
  todayInYangon,
  toIsoDate,
} from "../shared/payday";
import {
  computeInitialMonthlyDueDate,
  computeInitialYearlyDueDate,
} from "../shared/reminders";
import type { CurrencyCode, Reminder, ReminderRepeat } from "../shared/types";

interface ReminderModalProps {
  currency: CurrencyCode;
  editingReminder: Reminder | null;
  onClose: () => void;
  onSave: (params: {
    id?: string;
    createdAt?: number;
    title: string;
    repeat: ReminderRepeat;
    dueDate: string;
    amount?: number | null;
    lastCompletedCycle?: string | null;
    lastCompletedBy?: string | null;
    lastCompletedAt?: number | null;
  }) => void;
  onDelete?: (id: string) => void;
}

const PRESET_TITLES = ["Electricity bill", "Water bill", "Wi-Fi", "Rent"];
const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

export function ReminderModal({
  currency,
  editingReminder,
  onClose,
  onSave,
  onDelete,
}: ReminderModalProps) {
  const today = todayInYangon();
  const [todayYear, todayMonth, todayDay] = today.split("-").map(Number);

  const initialParts = (editingReminder?.dueDate ?? today).split("-").map(Number);

  const [title, setTitle] = useState(editingReminder?.title ?? "");
  const [repeat, setRepeat] = useState<ReminderRepeat>(
    editingReminder?.repeat ?? "monthly",
  );
  const [monthlyDay, setMonthlyDay] = useState<number>(
    editingReminder ? initialParts[2] : todayDay,
  );
  const [includeThisMonth, setIncludeThisMonth] = useState<boolean>(false);
  const [onceDate, setOnceDate] = useState<string>(
    editingReminder?.dueDate ?? today,
  );
  const [yearlyMonth, setYearlyMonth] = useState<number>(
    editingReminder ? initialParts[1] : todayMonth,
  );
  const [yearlyDay, setYearlyDay] = useState<number>(
    editingReminder ? initialParts[2] : todayDay,
  );
  const [amountInput, setAmountInput] = useState<string>(
    editingReminder?.amount
      ? minorToInputString(editingReminder.amount, currency)
      : "",
  );
  const [error, setError] = useState<string | null>(null);

  const monthlyDayPassedThisMonth = useMemo(() => {
    const clamped = Math.min(monthlyDay, daysInMonth(todayYear, todayMonth));
    return toIsoDate(todayYear, todayMonth, clamped) < today;
  }, [monthlyDay, todayYear, todayMonth, today]);

  const resolvedDueDate = useMemo(() => {
    if (repeat === "once") return onceDate || today;
    if (repeat === "monthly") {
      if (editingReminder && editingReminder.repeat === "monthly") {
        const [ey, em] = editingReminder.dueDate.split("-").map(Number);
        const clamped = Math.min(monthlyDay, daysInMonth(ey, em));
        return toIsoDate(ey, em, clamped);
      }
      return computeInitialMonthlyDueDate(monthlyDay, today, includeThisMonth);
    }
    if (editingReminder && editingReminder.repeat === "yearly") {
      const ey = Number(editingReminder.dueDate.slice(0, 4));
      const clamped = Math.min(yearlyDay, daysInMonth(ey, yearlyMonth));
      return toIsoDate(ey, yearlyMonth, clamped);
    }
    return computeInitialYearlyDueDate(yearlyMonth, yearlyDay, today, false);
  }, [
    repeat,
    onceDate,
    today,
    editingReminder,
    monthlyDay,
    includeThisMonth,
    yearlyMonth,
    yearlyDay,
  ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError("Enter event name");
      return;
    }
    const parsedAmount = amountInput.trim()
      ? parseMoneyInput(amountInput, currency)
      : null;
    if (amountInput.trim() && parsedAmount === null) {
      setError("Enter a valid amount or leave empty");
      return;
    }

    const repeatChanged = editingReminder && editingReminder.repeat !== repeat;

    onSave({
      id: editingReminder?.id,
      createdAt: editingReminder?.createdAt,
      title: title.trim(),
      repeat,
      dueDate: resolvedDueDate,
      amount: parsedAmount,
      lastCompletedCycle: repeatChanged
        ? null
        : editingReminder?.lastCompletedCycle ?? null,
      lastCompletedBy: repeatChanged
        ? null
        : editingReminder?.lastCompletedBy ?? null,
      lastCompletedAt: repeatChanged
        ? null
        : editingReminder?.lastCompletedAt ?? null,
    });
    onClose();
  };

  const maxDayForYearlyMonth = daysInMonth(todayYear, yearlyMonth);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-card rounded-t-3xl p-5 space-y-4 safe-bottom max-h-[90dvh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">
            {editingReminder ? "Edit Event" : "New Event"}
          </h3>
          <div className="flex items-center gap-1.5">
            {editingReminder && onDelete && (
              <button
                type="button"
                onClick={() => {
                  onDelete(editingReminder.id);
                  onClose();
                }}
                aria-label="Delete event"
                className="w-8 h-8 rounded-full bg-danger-soft text-danger flex items-center justify-center"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-subtle flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Optional quick-fill chips */}
        {!editingReminder && (
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {PRESET_TITLES.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setTitle(preset)}
                className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 transition ${
                  title === preset
                    ? "bg-brand text-brand-on"
                    : "bg-subtle text-muted hover:text-ink"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        )}

        {/* Title & optional amount */}
        <div className="grid grid-cols-5 gap-2.5">
          <div className="col-span-3">
            <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">
              Event
            </label>
            <input
              type="text"
              placeholder="e.g. Electricity bill"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              className="w-full px-3.5 py-2.5 rounded-xl bg-subtle text-ink text-sm outline-none focus:ring-2 focus:ring-brand/30"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">
              Amount ({currency})
            </label>
            <input
              type="text"
              inputMode={currency === "MMK" || currency === "THB" ? "numeric" : "decimal"}
              placeholder="Optional"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-subtle text-ink text-sm font-semibold tabular-nums outline-none focus:ring-2 focus:ring-brand/30"
            />
          </div>
        </div>

        {/* Repeat rule */}
        <div className="space-y-2">
          <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider">
            Repeat
          </label>
          <div className="grid grid-cols-3 p-1 rounded-2xl bg-subtle">
            {(
              [
                ["monthly", "Monthly"],
                ["once", "Once"],
                ["yearly", "Yearly"],
              ] as Array<[ReminderRepeat, string]>
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setRepeat(val)}
                className={`py-2 text-xs font-semibold rounded-xl transition ${
                  repeat === val
                    ? "bg-card text-ink shadow-xs"
                    : "text-muted hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Date Picker by Repeat Mode */}
        {repeat === "monthly" && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-muted uppercase tracking-wider">
                Day of Month
              </span>
              <span className="text-xs font-semibold text-ink">
                {formatIsoDateMedium(resolvedDueDate)}
              </span>
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setMonthlyDay(d)}
                  className={`h-8 rounded-full text-xs font-semibold transition ${
                    monthlyDay === d
                      ? "bg-brand text-brand-on"
                      : "bg-subtle text-ink hover:opacity-80"
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>

            {!editingReminder && monthlyDayPassedThisMonth && (
              <label className="flex items-center justify-between pt-1 cursor-pointer">
                <span className="text-xs text-muted">
                  Include this month (
                  {formatIsoDateShort(
                    toIsoDate(
                      todayYear,
                      todayMonth,
                      Math.min(monthlyDay, daysInMonth(todayYear, todayMonth)),
                    ),
                  )}
                  )
                </span>
                <input
                  type="checkbox"
                  checked={includeThisMonth}
                  onChange={(e) => setIncludeThisMonth(e.target.checked)}
                  className="w-4 h-4 accent-brand"
                />
              </label>
            )}
          </div>
        )}

        {repeat === "once" && (
          <div>
            <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">
              Date
            </label>
            <input
              type="date"
              value={onceDate}
              onChange={(e) => setOnceDate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-subtle text-ink text-sm font-semibold outline-none"
            />
          </div>
        )}

        {repeat === "yearly" && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-muted uppercase tracking-wider">
                Yearly Date
              </span>
              <span className="text-xs font-semibold text-ink">
                {formatIsoDateMedium(resolvedDueDate)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={yearlyMonth}
                onChange={(e) => {
                  const nextM = Number(e.target.value);
                  setYearlyMonth(nextM);
                  setYearlyDay((d) => Math.min(d, daysInMonth(todayYear, nextM)));
                }}
                className="px-3 py-2.5 rounded-xl bg-subtle text-ink text-sm font-semibold outline-none"
              >
                {MONTH_NAMES.map((name, idx) => (
                  <option key={name} value={idx + 1}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                value={Math.min(yearlyDay, maxDayForYearlyMonth)}
                onChange={(e) => setYearlyDay(Number(e.target.value))}
                className="px-3 py-2.5 rounded-xl bg-subtle text-ink text-sm font-semibold outline-none"
              >
                {Array.from({ length: maxDayForYearlyMonth }, (_, i) => i + 1).map(
                  (d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ),
                )}
              </select>
            </div>
          </div>
        )}

        {error && <p className="text-xs font-semibold text-danger">{error}</p>}

        <button
          type="submit"
          className="w-full py-3 rounded-2xl bg-brand text-brand-on font-semibold text-sm active:scale-[0.99] transition"
        >
          {editingReminder ? "Save Changes" : "Add Event"}
        </button>
      </form>
    </div>
  );
}
