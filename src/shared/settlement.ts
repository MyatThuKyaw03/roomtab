import { formatMoney } from "./money";
import type {
  CurrencyCode,
  Expense,
  ExpenseCategory,
  Member,
  Settlement,
} from "./types";

export interface MemberBalance {
  memberId: string;
  memberName: string;
  active: boolean;
  totalPaid: number;
  totalShare: number;
  settlementsSent: number;
  settlementsReceived: number;
  /**
   * Positive = creditor (others owe them).
   * Negative = debtor (they owe others).
   */
  netBalance: number;
}

export interface TransferInstruction {
  fromMemberId: string;
  fromName: string;
  toMemberId: string;
  toName: string;
  amount: number;
}

export interface MonthlySpendSummary {
  yearMonth: string;
  total: number;
  count: number;
  byCategory: Partial<Record<ExpenseCategory, number>>;
}

/**
 * Calculates exact net balance per roommate across all active (non-deleted)
 * expenses and settlements.
 *
 * Net_i = (Paid_i - Share_i) + SettlementsSent_i - SettlementsReceived_i
 * Invariant: sum(Net_i) === 0 across all involved members.
 */
export function calculateRoomBalances(
  members: Member[],
  expenses: Expense[],
  settlements: Settlement[],
): MemberBalance[] {
  const byId = new Map<string, MemberBalance>();

  for (const member of members) {
    byId.set(member.id, {
      memberId: member.id,
      memberName: member.name,
      active: member.active,
      totalPaid: 0,
      totalShare: 0,
      settlementsSent: 0,
      settlementsReceived: 0,
      netBalance: 0,
    });
  }

  const ensureEntry = (memberId: string): MemberBalance => {
    let entry = byId.get(memberId);
    if (!entry) {
      entry = {
        memberId,
        memberName: "Former Member",
        active: false,
        totalPaid: 0,
        totalShare: 0,
        settlementsSent: 0,
        settlementsReceived: 0,
        netBalance: 0,
      };
      byId.set(memberId, entry);
    }
    return entry;
  };

  for (const expense of expenses) {
    if (expense.deletedAt != null) continue;
    const payer = ensureEntry(expense.payerId);
    payer.totalPaid += expense.amount;

    for (const split of expense.splits) {
      if (split.amount <= 0) continue;
      const participant = ensureEntry(split.memberId);
      participant.totalShare += split.amount;
    }
  }

  for (const settlement of settlements) {
    if (settlement.deletedAt != null) continue;
    if (settlement.amount <= 0) continue;
    const from = ensureEntry(settlement.fromMemberId);
    const to = ensureEntry(settlement.toMemberId);
    from.settlementsSent += settlement.amount;
    to.settlementsReceived += settlement.amount;
  }

  const results = Array.from(byId.values()).map((entry) => ({
    ...entry,
    netBalance:
      entry.totalPaid -
      entry.totalShare +
      entry.settlementsSent -
      entry.settlementsReceived,
  }));

  return results.sort((a, b) => {
    if (b.netBalance !== a.netBalance) return b.netBalance - a.netBalance;
    return a.memberName.localeCompare(b.memberName);
  });
}

/**
 * Simplifies net balances into the minimum set of direct transfers
 * ("who needs to pay how much to whom") using greedy largest-debtor to
 * largest-creditor matching.
 */
export function simplifyDebts(
  balances: MemberBalance[],
): TransferInstruction[] {
  const creditors = balances
    .filter((b) => b.netBalance > 0)
    .map((b) => ({ id: b.memberId, name: b.memberName, remaining: b.netBalance }))
    .sort((a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name));

  const debtors = balances
    .filter((b) => b.netBalance < 0)
    .map((b) => ({
      id: b.memberId,
      name: b.memberName,
      remaining: Math.abs(b.netBalance),
    }))
    .sort((a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name));

  const transfers: TransferInstruction[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const amount = Math.min(debtor.remaining, creditor.remaining);

    if (amount > 0) {
      transfers.push({
        fromMemberId: debtor.id,
        fromName: debtor.name,
        toMemberId: creditor.id,
        toName: creditor.name,
        amount,
      });
    }

    debtor.remaining -= amount;
    creditor.remaining -= amount;

    if (debtor.remaining === 0) i++;
    if (creditor.remaining === 0) j++;
  }

  return transfers;
}

export function calculateMonthSpend(
  expenses: Expense[],
  yearMonth: string,
): MonthlySpendSummary {
  const byCategory: Partial<Record<ExpenseCategory, number>> = {};
  let total = 0;
  let count = 0;

  for (const expense of expenses) {
    if (expense.deletedAt != null) continue;
    if (!expense.date.startsWith(yearMonth)) continue;
    total += expense.amount;
    count += 1;
    byCategory[expense.category] =
      (byCategory[expense.category] ?? 0) + expense.amount;
  }

  return { yearMonth, total, count, byCategory };
}

export function formatChatSummary(params: {
  roomName: string;
  currency: CurrencyCode;
  balances: MemberBalance[];
  transfers: TransferInstruction[];
  monthSpend: number;
  monthLabel: string;
}): string {
  const { roomName, currency, balances, transfers, monthSpend, monthLabel } =
    params;

  const lines: string[] = [
    `${roomName} — ${monthLabel}`,
    `Total spend: ${formatMoney(monthSpend, currency)}`,
    "",
  ];

  if (transfers.length === 0) {
    lines.push("All settled.");
  } else {
    lines.push("Settlements:");
    for (const t of transfers) {
      lines.push(
        `• ${t.fromName} → ${t.toName}: ${formatMoney(t.amount, currency)}`,
      );
    }
  }

  const activeBalances = balances.filter(
    (b) => b.active || b.netBalance !== 0,
  );
  if (activeBalances.length > 0) {
    lines.push("", "Balances:");
    for (const b of activeBalances) {
      lines.push(
        `• ${b.memberName}: ${formatMoney(b.netBalance, currency, { signed: true })}`,
      );
    }
  }

  return lines.join("\n");
}
