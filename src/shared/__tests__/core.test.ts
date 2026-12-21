import { describe, expect, it } from "vitest";
import { BUNDLED_MYANMAR_HOLIDAYS } from "../bundledHolidays";
import { parseMyanmarHolidaysIcs } from "../ics";
import {
  formatMoney,
  parseMoneyInput,
  splitByWeights,
  splitEqually,
  validateCustomSplits,
} from "../money";
import {
  calculatePaydayForMonth,
  DEFAULT_PAYDAY_SETTINGS,
  getNextPayday,
  getUpcomingPaydays,
  getWeekdayHolidaysForYear,
} from "../payday";
import {
  calculateMonthSpend,
  calculateRoomBalances,
  simplifyDebts,
} from "../settlement";
import type { Expense, Member, Settlement } from "../types";

describe("money splitting and formatting (MMK)", () => {
  it("parses and formats whole MMK amounts accurately", () => {
    expect(parseMoneyInput("29,000", "MMK")).toBe(29000);
    expect(parseMoneyInput("0", "MMK")).toBeNull();
    expect(formatMoney(29000, "MMK")).toBe("29,000 MMK");
    expect(formatMoney(-9000, "MMK", { signed: true })).toBe("-9,000 MMK");
    expect(formatMoney(38000, "MMK", { signed: true })).toBe("+38,000 MMK");
  });

  it("distributes equal split remainders so sum always equals total", () => {
    const splits = splitEqually(10000, ["a", "b", "c"]);
    expect(splits.map((s) => s.amount)).toEqual([3334, 3333, 3333]);
    expect(splits.reduce((sum, s) => sum + s.amount, 0)).toBe(10000);
  });

  it("allocates weighted splits with exact integer sum", () => {
    const splits = splitByWeights(100000, [
      { memberId: "master", weight: 1.5 },
      { memberId: "room2", weight: 1 },
      { memberId: "room3", weight: 1 },
    ]);
    expect(splits.reduce((sum, s) => sum + s.amount, 0)).toBe(100000);
    expect(splits[0].amount).toBe(42857);
    expect(splits[1].amount).toBe(28572);
    expect(splits[2].amount).toBe(28571);
  });

  it("validates custom splits against total", () => {
    expect(
      validateCustomSplits(45000, [
        { memberId: "a", amount: 20000 },
        { memberId: "b", amount: 15000 },
        { memberId: "c", amount: 10000 },
      ]).valid,
    ).toBe(true);

    expect(
      validateCustomSplits(45000, [
        { memberId: "a", amount: 20000 },
        { memberId: "b", amount: 15000 },
      ]).diff,
    ).toBe(10000);
  });
});

describe("room balances and minimum-transfer settlement", () => {
  const members: Member[] = [
    { id: "a", roomId: "r1", name: "Myat", active: true, createdAt: 1, updatedAt: 1 },
    { id: "b", roomId: "r1", name: "Kyaw", active: true, createdAt: 2, updatedAt: 2 },
    { id: "c", roomId: "r1", name: "Lin", active: true, createdAt: 3, updatedAt: 3 },
  ];

  const expenses: Expense[] = [
    {
      id: "e1",
      roomId: "r1",
      title: "Groceries",
      amount: 60000,
      payerId: "a",
      date: "2026-12-05",
      category: "groceries",
      splitType: "equal",
      splits: splitEqually(60000, ["a", "b", "c"]),
      createdAt: 10,
      updatedAt: 10,
    },
    {
      id: "e2",
      roomId: "r1",
      title: "Wi-Fi",
      amount: 30000,
      payerId: "b",
      date: "2026-12-08",
      category: "utilities",
      splitType: "equal",
      splits: splitEqually(30000, ["a", "b", "c"]),
      createdAt: 20,
      updatedAt: 20,
    },
    {
      id: "e3",
      roomId: "r1",
      title: "Detergent",
      amount: 12000,
      payerId: "a",
      date: "2026-12-10",
      category: "supplies",
      splitType: "equal",
      splits: splitEqually(12000, ["a", "b", "c"]),
      createdAt: 30,
      updatedAt: 30,
    },
    {
      id: "e4",
      roomId: "r1",
      title: "Snacks (B & C only)",
      amount: 10000,
      payerId: "c",
      date: "2026-12-12",
      category: "food",
      splitType: "equal",
      splits: splitEqually(10000, ["b", "c"]),
      createdAt: 40,
      updatedAt: 40,
    },
    {
      id: "e5-deleted",
      roomId: "r1",
      title: "Deleted item",
      amount: 99000,
      payerId: "c",
      date: "2026-12-12",
      category: "other",
      splitType: "equal",
      splits: splitEqually(99000, ["a", "b", "c"]),
      createdAt: 45,
      updatedAt: 50,
      deletedAt: 50,
    },
  ];

  it("computes exact net balances summing to zero and simplifies to 2 transfers", () => {
    const balances = calculateRoomBalances(members, expenses, []);
    const byId = Object.fromEntries(balances.map((b) => [b.memberId, b.netBalance]));

    expect(byId).toEqual({ a: 38000, b: -9000, c: -29000 });
    expect(balances.reduce((sum, b) => sum + b.netBalance, 0)).toBe(0);

    const transfers = simplifyDebts(balances);
    expect(transfers).toEqual([
      {
        fromMemberId: "c",
        fromName: "Lin",
        toMemberId: "a",
        toName: "Myat",
        amount: 29000,
      },
      {
        fromMemberId: "b",
        fromName: "Kyaw",
        toMemberId: "a",
        toName: "Myat",
        amount: 9000,
      },
    ]);

    expect(calculateMonthSpend(expenses, "2026-12").total).toBe(112000);
  });

  it("recalculates immediately after partial and full settlements", () => {
    const partial: Settlement[] = [
      {
        id: "s1",
        roomId: "r1",
        fromMemberId: "c",
        toMemberId: "a",
        amount: 20000,
        date: "2026-12-15",
        createdAt: 60,
        updatedAt: 60,
      },
    ];
    const balances = calculateRoomBalances(members, expenses, partial);
    const byId = Object.fromEntries(balances.map((b) => [b.memberId, b.netBalance]));
    expect(byId).toEqual({ a: 18000, b: -9000, c: -9000 });

    const transfers = simplifyDebts(balances);
    expect(transfers).toHaveLength(2);
    expect(transfers.every((t) => t.amount === 9000 && t.toMemberId === "a")).toBe(true);
  });
});

describe("payday sub-feature and ICS holiday parsing", () => {
  it("defaults to shift backward and shifts Dec 26 2026 past Christmas to Dec 24", () => {
    expect(DEFAULT_PAYDAY_SETTINGS.shiftRule).toBe("backward");

    const dec2026 = calculatePaydayForMonth(2026, 12, BUNDLED_MYANMAR_HOLIDAYS);
    expect(dec2026.adjustedDate).toBe("2026-12-24");
    expect(dec2026.dayDelta).toBe(-2);

    const next = getNextPayday(BUNDLED_MYANMAR_HOLIDAYS, DEFAULT_PAYDAY_SETTINGS, "2026-12-21");
    expect(next.daysRemaining).toBe(3);
    expect(next.payday.adjustedDate).toBe("2026-12-24");

    const upcoming = getUpcomingPaydays(12, BUNDLED_MYANMAR_HOLIDAYS, DEFAULT_PAYDAY_SETTINGS, "2026-12-25");
    expect(upcoming).toHaveLength(12);
    expect(upcoming[0].adjustedDate).toBe("2027-01-26");
  });

  it("returns weekday-only Myanmar holidays excluding Saturdays and Sundays", () => {
    const list2026 = getWeekdayHolidaysForYear(BUNDLED_MYANMAR_HOLIDAYS, 2026);
    expect(list2026.length).toBeGreaterThan(15);
    expect(list2026.some((h) => h.date === "2026-01-04")).toBe(false); // Sun
    expect(list2026.some((h) => h.date === "2026-04-11")).toBe(false); // Sat
    expect(list2026.some((h) => h.date === "2026-12-25")).toBe(true); // Fri
  });

  it("parses Google Calendar ICS filtering out observances and merging duplicate dates", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20260222",
      "DTEND;VALUE=DATE:20260223",
      "DESCRIPTION:Observance\\nTo hide observances\\, go to Settings",
      "SUMMARY:Working Day",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20260302",
      "DTEND;VALUE=DATE:20260303",
      "DESCRIPTION:Public holiday",
      "SUMMARY:Full Moon Day of Tabaung",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20260302",
      "DTEND;VALUE=DATE:20260303",
      "DESCRIPTION:Public holiday",
      "SUMMARY:Peasants' Day",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const parsed = parseMyanmarHolidaysIcs(ics);
    expect(parsed["2026-02-22"]).toBeUndefined();
    expect(parsed["2026-03-02"]).toBe("Full Moon Day of Tabaung & Peasants' Day");
  });
});
