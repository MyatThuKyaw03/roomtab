import { useMemo, useState } from "react";
import { Trash2, X } from "lucide-react";
import {
  formatMoney,
  minorToInputString,
  parseMoneyInput,
  splitByWeights,
  splitEqually,
  validateCustomSplits,
} from "../shared/money";
import { todayInYangon } from "../shared/payday";
import type {
  CurrencyCode,
  Expense,
  ExpenseCategory,
  ExpenseSplit,
  Member,
  SplitType,
} from "../shared/types";

interface ExpenseModalProps {
  currency: CurrencyCode;
  members: Member[];
  defaultPayerId: string | null;
  editingExpense: Expense | null;
  onClose: () => void;
  onSave: (params: {
    id?: string;
    createdAt?: number;
    title: string;
    amount: number;
    payerId: string;
    date: string;
    category: ExpenseCategory;
    splitType: SplitType;
    splits: ExpenseSplit[];
    note?: string;
  }) => void;
  onDelete?: (id: string) => void;
}

const PRESETS: Array<{ label: string; category: ExpenseCategory }> = [
  { label: "Water", category: "water" },
  { label: "Groceries", category: "groceries" },
  { label: "Electricity", category: "utilities" },
  { label: "Wi-Fi", category: "utilities" },
  { label: "Supplies", category: "supplies" },
  { label: "Rent", category: "rent" },
];

export function ExpenseModal({
  currency,
  members,
  defaultPayerId,
  editingExpense,
  onClose,
  onSave,
  onDelete,
}: ExpenseModalProps) {
  const selectableMembers = useMemo(() => {
    const involvedIds = new Set<string>(
      editingExpense
        ? [editingExpense.payerId, ...editingExpense.splits.map((s) => s.memberId)]
        : [],
    );
    return members.filter((m) => m.active || involvedIds.has(m.id));
  }, [members, editingExpense]);

  const initialPayer =
    editingExpense?.payerId ??
    defaultPayerId ??
    selectableMembers[0]?.id ??
    "";

  const memberLabel = (m: Member) =>
    defaultPayerId && m.id === defaultPayerId ? "Me" : m.name;

  const [title, setTitle] = useState(editingExpense?.title ?? "");
  const [amountInput, setAmountInput] = useState(
    editingExpense ? minorToInputString(editingExpense.amount, currency) : "",
  );
  const [payerId, setPayerId] = useState(initialPayer);
  const [date, setDate] = useState(editingExpense?.date ?? todayInYangon());
  const [category, setCategory] = useState<ExpenseCategory>(
    editingExpense?.category ?? "groceries",
  );
  const [splitType, setSplitType] = useState<SplitType>(
    editingExpense?.splitType ?? "equal",
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    editingExpense
      ? editingExpense.splits.map((s) => s.memberId)
      : selectableMembers.map((m) => m.id),
  );
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    if (editingExpense && editingExpense.splitType === "custom") {
      for (const s of editingExpense.splits) {
        map[s.memberId] = minorToInputString(s.amount, currency);
      }
    }
    return map;
  });
  const [weights, setWeights] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const m of selectableMembers) {
      const existing = editingExpense?.splits.find((s) => s.memberId === m.id);
      map[m.id] = existing?.weight ?? (editingExpense ? (existing ? 1 : 0) : 1);
    }
    return map;
  });
  const [note, setNote] = useState(editingExpense?.note ?? "");
  const [error, setError] = useState<string | null>(null);

  const parsedTotal = parseMoneyInput(amountInput, currency) ?? 0;

  const computedSplits = useMemo<ExpenseSplit[]>(() => {
    if (parsedTotal <= 0) return [];
    if (splitType === "equal") {
      return splitEqually(parsedTotal, selectedIds);
    }
    if (splitType === "weighted") {
      const entries = selectableMembers
        .map((m) => ({ memberId: m.id, weight: weights[m.id] ?? 0 }))
        .filter((e) => e.weight > 0);
      return splitByWeights(parsedTotal, entries);
    }
    // Custom
    return selectableMembers
      .map((m) => ({
        memberId: m.id,
        amount: parseMoneyInput(customAmounts[m.id] ?? "", currency) ?? 0,
      }))
      .filter((s) => s.amount > 0);
  }, [
    parsedTotal,
    splitType,
    selectedIds,
    selectableMembers,
    weights,
    customAmounts,
    currency,
  ]);

  const customValidation = useMemo(
    () => validateCustomSplits(parsedTotal, computedSplits),
    [parsedTotal, computedSplits],
  );

  const toggleParticipant = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError("Enter what was bought");
      return;
    }
    if (parsedTotal <= 0) {
      setError("Enter a valid amount");
      return;
    }
    if (!payerId) {
      setError("Select who paid");
      return;
    }
    if (computedSplits.length === 0) {
      setError("Select at least one person to split with");
      return;
    }
    if (splitType === "custom" && !customValidation.valid) {
      setError(
        customValidation.diff > 0
          ? `${formatMoney(customValidation.diff, currency)} unassigned`
          : `${formatMoney(Math.abs(customValidation.diff), currency)} over total`,
      );
      return;
    }

    onSave({
      id: editingExpense?.id,
      createdAt: editingExpense?.createdAt,
      title: title.trim(),
      amount: parsedTotal,
      payerId,
      date,
      category,
      splitType,
      splits: computedSplits,
      note: note.trim() || undefined,
    });
    onClose();
  };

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
            {editingExpense ? "Edit Expense" : "Add Expense"}
          </h3>
          <div className="flex items-center gap-1.5">
            {editingExpense && onDelete && (
              <button
                type="button"
                onClick={() => {
                  onDelete(editingExpense.id);
                  onClose();
                }}
                aria-label="Delete expense"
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

        {/* Quick presets */}
        {!editingExpense && (
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setTitle(p.label);
                  setCategory(p.category);
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 transition ${
                  title === p.label
                    ? "bg-brand text-brand-on"
                    : "bg-subtle text-muted hover:text-ink"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}

        {/* Title & Amount */}
        <div className="grid grid-cols-5 gap-2.5">
          <div className="col-span-3">
            <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">
              Item
            </label>
            <input
              type="text"
              placeholder="e.g. Drinking water"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              className="w-full px-3.5 py-2.5 rounded-xl bg-subtle text-ink text-sm outline-none focus:ring-2 focus:ring-brand/40"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">
              Amount ({currency})
            </label>
            <input
              type="text"
              inputMode={currency === "MMK" || currency === "THB" ? "numeric" : "decimal"}
              placeholder="0"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-subtle text-ink text-sm font-bold tabular-nums outline-none focus:ring-2 focus:ring-brand/40"
            />
          </div>
        </div>

        {/* Paid by */}
        <div>
          <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1.5">
            Paid by
          </label>
          <div className="flex flex-wrap gap-1.5">
            {selectableMembers.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPayerId(m.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                  payerId === m.id
                    ? "bg-brand text-brand-on"
                    : "bg-subtle text-ink hover:opacity-80"
                }`}
              >
                {memberLabel(m)}
              </button>
            ))}
          </div>
        </div>

        {/* Split Mode */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-semibold text-muted uppercase tracking-wider">
              Split
            </label>
            {splitType === "equal" && parsedTotal > 0 && selectedIds.length > 0 && (
              <span className="text-xs font-semibold text-ink tabular-nums">
                {formatMoney(Math.round(parsedTotal / selectedIds.length), currency)} / person
              </span>
            )}
            {splitType === "custom" && parsedTotal > 0 && (
              <span
                className={`text-xs font-semibold tabular-nums ${
                  customValidation.diff === 0 ? "text-positive" : "text-accent"
                }`}
              >
                {customValidation.diff === 0
                  ? "Balanced"
                  : `${formatMoney(Math.abs(customValidation.diff), currency)} ${
                      customValidation.diff > 0 ? "left" : "over"
                    }`}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 p-1 rounded-2xl bg-subtle">
            {(
              [
                ["equal", "Equal"],
                ["custom", "Custom"],
                ["weighted", "Shares"],
              ] as Array<[SplitType, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setSplitType(mode)}
                className={`py-1.5 text-xs font-semibold rounded-xl transition ${
                  splitType === mode
                    ? "bg-card text-ink shadow-xs"
                    : "text-muted hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {splitType === "equal" && (
            <div className="flex flex-wrap gap-1.5">
              {selectableMembers.map((m) => {
                const active = selectedIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleParticipant(m.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                      active
                        ? "bg-brand text-brand-on"
                        : "bg-subtle text-muted line-through"
                    }`}
                  >
                    {memberLabel(m)}
                  </button>
                );
              })}
            </div>
          )}

          {splitType === "custom" && (
            <div className="space-y-2">
              {selectableMembers.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium truncate">{memberLabel(m)}</span>
                  <input
                    type="text"
                    inputMode={currency === "MMK" || currency === "THB" ? "numeric" : "decimal"}
                    placeholder="0"
                    value={customAmounts[m.id] ?? ""}
                    onChange={(e) =>
                      setCustomAmounts((prev) => ({
                        ...prev,
                        [m.id]: e.target.value,
                      }))
                    }
                    className="w-32 px-3 py-1.5 rounded-xl bg-subtle text-right text-sm font-semibold tabular-nums outline-none focus:ring-2 focus:ring-brand/40"
                  />
                </div>
              ))}
            </div>
          )}

          {splitType === "weighted" && (
            <div className="space-y-2">
              {selectableMembers.map((m) => {
                const w = weights[m.id] ?? 0;
                const share = computedSplits.find((s) => s.memberId === m.id)?.amount ?? 0;
                return (
                  <div key={m.id} className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{memberLabel(m)}</div>
                      {parsedTotal > 0 && (
                        <div className="text-[11px] text-muted tabular-nums">
                          {formatMoney(share, currency)}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      {[0, 1, 1.5, 2].map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() =>
                            setWeights((prev) => ({ ...prev, [m.id]: val }))
                          }
                          className={`w-9 h-8 rounded-lg text-xs font-semibold transition ${
                            w === val
                              ? "bg-brand text-brand-on"
                              : "bg-subtle text-muted"
                          }`}
                        >
                          {val === 0 ? "0" : `${val}×`}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Date & Optional Note */}
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">
              Date
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-subtle text-ink text-xs font-semibold outline-none focus:ring-2 focus:ring-brand/40"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">
              Note
            </label>
            <input
              type="text"
              placeholder="Optional"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={140}
              className="w-full px-3 py-2 rounded-xl bg-subtle text-ink text-xs outline-none focus:ring-2 focus:ring-brand/40"
            />
          </div>
        </div>

        {error && <p className="text-xs font-semibold text-danger">{error}</p>}

        <button
          type="submit"
          className="w-full py-3 rounded-2xl bg-brand text-brand-on font-semibold text-sm active:scale-[0.99] transition"
        >
          {editingExpense ? "Save Changes" : "Add Expense"}
        </button>
      </form>
    </div>
  );
}
