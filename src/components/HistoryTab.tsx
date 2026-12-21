import { useMemo, useState } from "react";
import { ArrowRight, HandCoins, Receipt, Trash2 } from "lucide-react";
import { formatMoney } from "../shared/money";
import { formatIsoDateShort } from "../shared/payday";
import type { CurrencyCode, Expense, Member, Settlement } from "../shared/types";

interface HistoryTabProps {
  currency: CurrencyCode;
  currentMemberId: string | null;
  members: Member[];
  expenses: Expense[];
  settlements: Settlement[];
  onEditExpense: (expense: Expense) => void;
  onDeleteSettlement: (id: string) => void;
}

type FilterKind = "all" | "expenses" | "payments";

type ActivityItem =
  | { kind: "expense"; date: string; createdAt: number; expense: Expense }
  | {
      kind: "settlement";
      date: string;
      createdAt: number;
      settlement: Settlement;
    };

export function HistoryTab({
  currency,
  currentMemberId,
  members,
  expenses,
  settlements,
  onEditExpense,
  onDeleteSettlement,
}: HistoryTabProps) {
  const [filterKind, setFilterKind] = useState<FilterKind>("all");
  const [selectedMonth, setSelectedMonth] = useState<string>("all");

  const memberLabel = (id: string) => {
    if (currentMemberId && id === currentMemberId) return "Me";
    return members.find((m) => m.id === id)?.name ?? "Former";
  };

  const activeExpenses = useMemo(
    () => expenses.filter((e) => e.deletedAt == null),
    [expenses],
  );
  const activeSettlements = useMemo(
    () => settlements.filter((s) => s.deletedAt == null),
    [settlements],
  );

  const months = useMemo(() => {
    const set = new Set<string>();
    activeExpenses.forEach((e) => set.add(e.date.slice(0, 7)));
    activeSettlements.forEach((s) => set.add(s.date.slice(0, 7)));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [activeExpenses, activeSettlements]);

  const items = useMemo<ActivityItem[]>(() => {
    const list: ActivityItem[] = [];
    if (filterKind !== "payments") {
      for (const expense of activeExpenses) {
        if (selectedMonth === "all" || expense.date.startsWith(selectedMonth)) {
          list.push({
            kind: "expense",
            date: expense.date,
            createdAt: expense.createdAt,
            expense,
          });
        }
      }
    }
    if (filterKind !== "expenses") {
      for (const settlement of activeSettlements) {
        if (
          selectedMonth === "all" ||
          settlement.date.startsWith(selectedMonth)
        ) {
          list.push({
            kind: "settlement",
            date: settlement.date,
            createdAt: settlement.createdAt,
            settlement,
          });
        }
      }
    }
    return list.sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return b.createdAt - a.createdAt;
    });
  }, [activeExpenses, activeSettlements, filterKind, selectedMonth]);

  const totalShownSpend = useMemo(
    () =>
      items.reduce(
        (sum, item) => (item.kind === "expense" ? sum + item.expense.amount : sum),
        0,
      ),
    [items],
  );

  return (
    <div className="space-y-3 pb-24">
      <div className="grid grid-cols-3 p-1 rounded-2xl bg-subtle">
        {(
          [
            ["all", "All"],
            ["expenses", "Expenses"],
            ["payments", "Payments"],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setFilterKind(val)}
            className={`py-2 text-xs font-semibold rounded-xl transition ${
              filterKind === val
                ? "bg-card text-ink shadow-xs"
                : "text-muted hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {months.length > 0 && (
        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            <button
              type="button"
              onClick={() => setSelectedMonth("all")}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition ${
                selectedMonth === "all"
                  ? "bg-brand text-brand-on"
                  : "bg-subtle text-muted hover:text-ink"
              }`}
            >
              All
            </button>
            {months.map((ym) => (
              <button
                key={ym}
                type="button"
                onClick={() => setSelectedMonth(ym)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition ${
                  selectedMonth === ym
                    ? "bg-brand text-brand-on"
                    : "bg-subtle text-muted hover:text-ink"
                }`}
              >
                {formatYearMonthShort(ym)}
              </button>
            ))}
          </div>
          {filterKind !== "payments" && (
            <span className="text-xs font-bold text-muted shrink-0 tabular-nums">
              {formatMoney(totalShownSpend, currency)}
            </span>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <div className="bg-card border border-border rounded-3xl p-8 text-center text-sm text-muted">
          No activity yet
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((item) => {
            if (item.kind === "expense") {
              const e = item.expense;
              return (
                <button
                  key={`exp-${e.id}`}
                  type="button"
                  onClick={() => onEditExpense(e)}
                  className="w-full text-left bg-card border border-border rounded-2xl px-3.5 py-3 flex items-center gap-3 hover:bg-subtle/50 transition"
                >
                  <div className="w-9 h-9 rounded-xl bg-subtle text-muted flex items-center justify-center shrink-0">
                    <Receipt className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">
                      {e.title}
                    </div>
                    <div className="text-xs text-muted truncate">
                      {memberLabel(e.payerId)} • {formatIsoDateShort(e.date)} •{" "}
                      {e.splits.map((s) => memberLabel(s.memberId)).join(", ")}
                    </div>
                  </div>
                  <div className="text-sm font-bold tabular-nums shrink-0">
                    {formatMoney(e.amount, currency)}
                  </div>
                </button>
              );
            }

            const s = item.settlement;
            return (
              <div
                key={`set-${s.id}`}
                className="bg-card border border-border rounded-2xl px-3.5 py-3 flex items-center gap-3"
              >
                <div className="w-9 h-9 rounded-xl bg-subtle text-ink flex items-center justify-center shrink-0">
                  <HandCoins className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-sm font-semibold truncate">
                    <span className="truncate">{memberLabel(s.fromMemberId)}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-muted shrink-0" />
                    <span className="truncate">{memberLabel(s.toMemberId)}</span>
                  </div>
                  <div className="text-xs text-muted truncate">
                    Paid • {formatIsoDateShort(s.date)}
                    {s.note ? ` • ${s.note}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-bold text-positive tabular-nums">
                    {formatMoney(s.amount, currency)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteSettlement(s.id)}
                    aria-label="Remove payment"
                    className="p-1.5 rounded-lg text-muted hover:text-danger hover:bg-danger-soft transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function formatYearMonthShort(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    year: "2-digit",
  }).format(dt);
}
