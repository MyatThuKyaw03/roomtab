import type { CurrencyCode, ExpenseSplit } from "./types";

export interface CurrencyMeta {
  code: CurrencyCode;
  label: string;
  decimals: number;
}

export const CURRENCY_META: Record<CurrencyCode, CurrencyMeta> = {
  MMK: { code: "MMK", label: "MMK", decimals: 0 },
  THB: { code: "THB", label: "THB", decimals: 0 },
  SGD: { code: "SGD", label: "SGD", decimals: 2 },
  USD: { code: "USD", label: "USD", decimals: 2 },
};

export const SUPPORTED_CURRENCIES: CurrencyCode[] = ["MMK", "THB", "SGD", "USD"];

export function getCurrencyFactor(currency: CurrencyCode): number {
  const decimals = CURRENCY_META[currency]?.decimals ?? 0;
  return 10 ** decimals;
}

/**
 * Parses a user-entered string like "25,000" or "12.50" into an exact integer
 * in the currency's smallest unit. Returns null if invalid or <= 0.
 */
export function parseMoneyInput(
  raw: string,
  currency: CurrencyCode = "MMK",
): number | null {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!cleaned) return null;
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  const factor = getCurrencyFactor(currency);
  const minor = Math.round(num * factor);
  return minor > 0 ? minor : null;
}

export function minorToInputString(
  minorAmount: number,
  currency: CurrencyCode = "MMK",
): string {
  const meta = CURRENCY_META[currency] ?? CURRENCY_META.MMK;
  if (meta.decimals === 0) return String(Math.round(minorAmount));
  const factor = 10 ** meta.decimals;
  return (minorAmount / factor).toFixed(meta.decimals);
}

export function formatMoney(
  minorAmount: number,
  currency: CurrencyCode = "MMK",
  options?: { signed?: boolean; compact?: boolean },
): string {
  const meta = CURRENCY_META[currency] ?? CURRENCY_META.MMK;
  const factor = 10 ** meta.decimals;
  const value = minorAmount / factor;
  const absValue = Math.abs(value);

  const formattedNumber = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  }).format(absValue);

  const sign =
    minorAmount < 0 ? "-" : options?.signed && minorAmount > 0 ? "+" : "";

  if (options?.compact) {
    return `${sign}${formattedNumber}`;
  }
  return `${sign}${formattedNumber} ${meta.label}`;
}

/**
 * Splits an integer total equally among participants while guaranteeing
 * that the sum of individual integer shares equals total exactly.
 */
export function splitEqually(
  total: number,
  participantIds: string[],
): ExpenseSplit[] {
  const unique = Array.from(new Set(participantIds));
  if (unique.length === 0 || total <= 0) return [];

  const n = unique.length;
  const base = Math.floor(total / n);
  const remainder = total - base * n;

  return unique.map((memberId, index) => ({
    memberId,
    amount: base + (index < remainder ? 1 : 0),
  }));
}

/**
 * Splits an integer total proportionally by weights using the largest-remainder
 * (Hamilton) method so integer shares always sum to total exactly.
 */
export function splitByWeights(
  total: number,
  entries: Array<{ memberId: string; weight: number }>,
): ExpenseSplit[] {
  const valid = entries.filter((e) => e.weight > 0);
  if (valid.length === 0 || total <= 0) return [];

  const totalWeight = valid.reduce((sum, e) => sum + e.weight, 0);
  if (totalWeight <= 0) return [];

  const provisional = valid.map((e, index) => {
    const exact = (total * e.weight) / totalWeight;
    const floored = Math.floor(exact);
    return {
      index,
      memberId: e.memberId,
      weight: e.weight,
      floored,
      fraction: exact - floored,
    };
  });

  let remaining = total - provisional.reduce((sum, p) => sum + p.floored, 0);
  const sortedByRemainder = [...provisional].sort((a, b) => {
    if (b.fraction !== a.fraction) return b.fraction - a.fraction;
    return a.index - b.index;
  });

  const extras = new Map<number, number>();
  for (let i = 0; i < sortedByRemainder.length && remaining > 0; i++) {
    extras.set(sortedByRemainder[i].index, 1);
    remaining -= 1;
  }

  return provisional.map((p) => ({
    memberId: p.memberId,
    weight: p.weight,
    amount: p.floored + (extras.get(p.index) ?? 0),
  }));
}

export function validateCustomSplits(
  total: number,
  splits: ExpenseSplit[],
): { valid: boolean; sum: number; diff: number } {
  const sum = splits.reduce((acc, s) => acc + Math.max(0, Math.round(s.amount)), 0);
  const diff = total - sum;
  return {
    valid: total > 0 && splits.length > 0 && diff === 0,
    sum,
    diff,
  };
}
