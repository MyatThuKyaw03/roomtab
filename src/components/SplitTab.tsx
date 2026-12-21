import {
  ArrowRight,
  CheckCircle2,
  Copy,
  HandCoins,
  Plus,
  Receipt,
} from "lucide-react";
import { formatMoney } from "../shared/money";
import { formatIsoDateShort } from "../shared/payday";
import type {
  MemberBalance,
  TransferInstruction,
} from "../shared/settlement";
import type { CurrencyCode, Expense, Member } from "../shared/types";

interface SplitTabProps {
  currency: CurrencyCode;
  currentMemberId: string | null;
  members: Member[];
  balances: MemberBalance[];
  transfers: TransferInstruction[];
  monthSpend: number;
  monthLabel: string;
  recentExpenses: Expense[];
  onAddExpense: () => void;
  onEditExpense: (expense: Expense) => void;
  onPayTransfer: (transfer: TransferInstruction) => void;
  onOpenManualSettle: () => void;
  onCopySummary: () => void;
  onSeeAllHistory: () => void;
}

export function SplitTab({
  currency,
  currentMemberId,
  members,
  balances,
  transfers,
  monthSpend,
  monthLabel,
  recentExpenses,
  onAddExpense,
  onEditExpense,
  onPayTransfer,
  onOpenManualSettle,
  onCopySummary,
  onSeeAllHistory,
}: SplitTabProps) {
  const memberLabel = (id: string, fallback?: string) => {
    if (currentMemberId && id === currentMemberId) return "Me";
    return fallback ?? members.find((m) => m.id === id)?.name ?? "Former";
  };

  const visibleBalances = balances.filter(
    (b) => b.active || b.netBalance !== 0,
  );

  return (
    <div className="space-y-4 pb-24">
      {/* Who Pays Whom Card */}
      <section className="bg-card border border-border rounded-3xl p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-semibold text-muted uppercase tracking-wider">
            Who Pays Whom
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCopySummary}
              className="px-2.5 py-1 rounded-full bg-subtle text-muted hover:text-ink text-xs font-semibold inline-flex items-center gap-1 transition"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy
            </button>
            <button
              type="button"
              onClick={onOpenManualSettle}
              className="px-2.5 py-1 rounded-full bg-subtle text-muted hover:text-ink text-xs font-semibold inline-flex items-center gap-1 transition"
            >
              <HandCoins className="w-3.5 h-3.5" />
              Settle
            </button>
          </div>
        </div>

        {transfers.length === 0 ? (
          <div className="flex items-center gap-2.5 py-3 px-3 rounded-2xl bg-subtle text-ink">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-muted" />
            <span className="text-sm font-semibold">All settled</span>
          </div>
        ) : (
          <div className="space-y-2">
            {transfers.map((t) => (
              <div
                key={`${t.fromMemberId}-${t.toMemberId}`}
                className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-subtle/80"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-sm font-semibold truncate">
                    <span className="truncate">
                      {memberLabel(t.fromMemberId, t.fromName)}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-muted shrink-0" />
                    <span className="truncate">
                      {memberLabel(t.toMemberId, t.toName)}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-accent tabular-nums">
                    {formatMoney(t.amount, currency)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onPayTransfer(t)}
                  className="px-3.5 py-1.5 rounded-xl bg-brand text-brand-on text-xs font-semibold shrink-0 active:scale-95 transition"
                >
                  Pay
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Balances & Monthly Total */}
      <section className="bg-card border border-border rounded-3xl p-4">
        <div className="flex items-baseline justify-between mb-3">
          <h2 className="text-xs font-semibold text-muted uppercase tracking-wider">
            Balances
          </h2>
          <div className="text-xs text-muted">
            {monthLabel}:{" "}
            <span className="font-bold text-ink tabular-nums">
              {formatMoney(monthSpend, currency)}
            </span>
          </div>
        </div>

        <div className="divide-y divide-border/70">
          {visibleBalances.map((b) => (
            <div
              key={b.memberId}
              className="flex items-center justify-between py-2.5 first:pt-0.5 last:pb-0.5"
            >
              <div className="min-w-0 pr-3">
                <div className="text-sm font-semibold truncate">
                  {memberLabel(b.memberId, b.memberName)}
                </div>
                <div className="text-xs text-muted tabular-nums">
                  Paid {formatMoney(b.totalPaid, currency)}
                </div>
              </div>

              <div
                className={`text-sm font-bold tabular-nums ${
                  b.netBalance > 0
                    ? "text-positive"
                    : b.netBalance < 0
                      ? "text-accent"
                      : "text-muted"
                }`}
              >
                {b.netBalance === 0
                  ? "Settled"
                  : formatMoney(b.netBalance, currency, { signed: true })}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Recent Expenses */}
      <section className="bg-card border border-border rounded-3xl p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-semibold text-muted uppercase tracking-wider">
            Recent
          </h2>
          <button
            type="button"
            onClick={onSeeAllHistory}
            className="text-xs font-semibold text-ink hover:opacity-70"
          >
            All
          </button>
        </div>

        {recentExpenses.length === 0 ? (
          <button
            type="button"
            onClick={onAddExpense}
            className="w-full py-5 rounded-2xl bg-subtle/60 text-muted text-sm font-medium flex flex-col items-center gap-1.5 hover:text-ink transition"
          >
            <Receipt className="w-5 h-5 opacity-70" />
            <span>Add first expense</span>
          </button>
        ) : (
          <div className="space-y-2">
            {recentExpenses.map((expense) => (
              <button
                key={expense.id}
                type="button"
                onClick={() => onEditExpense(expense)}
                className="w-full text-left flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl bg-subtle/60 hover:bg-subtle transition"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold truncate">
                    {expense.title}
                  </div>
                  <div className="text-xs text-muted truncate">
                    {memberLabel(expense.payerId)} •{" "}
                    {formatIsoDateShort(expense.date)} •{" "}
                    {expense.splits.length}p
                  </div>
                </div>
                <div className="text-sm font-bold tabular-nums shrink-0">
                  {formatMoney(expense.amount, currency)}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Floating Add Expense Button */}
      <button
        type="button"
        onClick={onAddExpense}
        className="fixed right-5 bottom-24 z-30 h-13 px-5 rounded-full bg-brand text-brand-on font-semibold text-sm shadow-lg inline-flex items-center gap-2 active:scale-95 transition"
      >
        <Plus className="w-5 h-5" />
        Add
      </button>
    </div>
  );
}
