import { useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { minorToInputString, parseMoneyInput } from "../shared/money";
import { todayInYangon } from "../shared/payday";
import type { TransferInstruction } from "../shared/settlement";
import type { CurrencyCode, Member } from "../shared/types";

interface SettleModalProps {
  currency: CurrencyCode;
  currentMemberId: string | null;
  members: Member[];
  suggestedTransfer: TransferInstruction | null;
  onClose: () => void;
  onConfirm: (params: {
    fromMemberId: string;
    toMemberId: string;
    amount: number;
    date: string;
    note?: string;
  }) => void;
}

export function SettleModal({
  currency,
  currentMemberId,
  members,
  suggestedTransfer,
  onClose,
  onConfirm,
}: SettleModalProps) {
  const memberLabel = (m: Member) =>
    currentMemberId && m.id === currentMemberId ? "Me" : m.name;
  const activeMembers = members.filter(
    (m) =>
      m.active ||
      m.id === suggestedTransfer?.fromMemberId ||
      m.id === suggestedTransfer?.toMemberId,
  );

  const [fromId, setFromId] = useState(
    suggestedTransfer?.fromMemberId ?? activeMembers[0]?.id ?? "",
  );
  const [toId, setToId] = useState(
    suggestedTransfer?.toMemberId ?? activeMembers[1]?.id ?? activeMembers[0]?.id ?? "",
  );
  const [amountInput, setAmountInput] = useState(
    suggestedTransfer ? minorToInputString(suggestedTransfer.amount, currency) : "",
  );
  const [date, setDate] = useState(todayInYangon());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const amount = parseMoneyInput(amountInput, currency);
    if (!fromId || !toId || fromId === toId) {
      setError("Pick two different roommates");
      return;
    }
    if (!amount || amount <= 0) {
      setError("Enter a valid amount");
      return;
    }
    onConfirm({
      fromMemberId: fromId,
      toMemberId: toId,
      amount,
      date,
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
        className="w-full max-w-md bg-card rounded-t-3xl p-5 space-y-4 safe-bottom"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">Record Payment</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-subtle flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div>
            <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">
              From
            </label>
            <select
              value={fromId}
              onChange={(e) => setFromId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-subtle text-ink text-sm font-semibold outline-none"
            >
              {activeMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {memberLabel(m)}
                </option>
              ))}
            </select>
          </div>
          <ArrowRight className="w-4 h-4 text-muted mt-5" />
          <div>
            <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">
              To
            </label>
            <select
              value={toId}
              onChange={(e) => setToId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-subtle text-ink text-sm font-semibold outline-none"
            >
              {activeMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {memberLabel(m)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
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
          <div>
            <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">
              Date
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-subtle text-ink text-xs font-semibold outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">
            Note
          </label>
          <input
            type="text"
            placeholder="e.g. KBZPay, Cash"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={120}
            className="w-full px-3.5 py-2 rounded-xl bg-subtle text-ink text-sm outline-none focus:ring-2 focus:ring-brand/40"
          />
        </div>

        {error && <p className="text-xs font-semibold text-danger">{error}</p>}

        <button
          type="submit"
          className="w-full py-3 rounded-2xl bg-brand text-brand-on font-semibold text-sm active:scale-[0.99] transition"
        >
          Confirm Payment
        </button>
      </form>
    </div>
  );
}
