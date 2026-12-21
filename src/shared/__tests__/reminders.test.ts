import { describe, expect, it } from "vitest";
import {
  buildDueTodayPushMessage,
  computeInitialMonthlyDueDate,
  computeReminderOccurrence,
  isDueTodayForPush,
  sortOccurrences,
} from "../reminders";
import type { Reminder } from "../types";

function makeReminder(overrides: Partial<Reminder>): Reminder {
  return {
    id: "rem-1",
    roomId: "r1",
    title: "Electricity bill",
    repeat: "monthly",
    dueDate: "2026-12-13",
    amount: 25000,
    lastCompletedCycle: null,
    lastCompletedBy: null,
    lastCompletedAt: null,
    createdAt: 100,
    updatedAt: 100,
    deletedAt: null,
    ...overrides,
  };
}

describe("reminders recurrence, overdue, and event-day-only push", () => {
  it("shows unpaid monthly bill as overdue and advances to next month on 1-click Done", () => {
    const bill = makeReminder({ dueDate: "2026-12-13" });

    // On Dec 21, Dec 13 is overdue by 8 days
    const overdue = computeReminderOccurrence(bill, "2026-12-21");
    expect(overdue.status).toBe("overdue");
    expect(overdue.dueDate).toBe("2026-12-13");
    expect(overdue.daysUntil).toBe(-8);
    expect(overdue.cycleKey).toBe("2026-12");

    // Mark Done for 2026-12 -> immediately advances to Jan 13, 2027
    const doneBill = makeReminder({
      dueDate: "2026-12-13",
      lastCompletedCycle: "2026-12",
    });
    const next = computeReminderOccurrence(doneBill, "2026-12-21");
    expect(next.status).toBe("upcoming");
    expect(next.dueDate).toBe("2027-01-13");
    expect(next.daysUntil).toBe(23);
    expect(next.cycleKey).toBe("2027-01");
  });

  it("clamps monthly day 31 safely to Feb 28 / Feb 29", () => {
    const rent = makeReminder({
      title: "Rent",
      dueDate: "2026-01-31",
      lastCompletedCycle: "2026-01",
    });
    const feb2026 = computeReminderOccurrence(rent, "2026-02-10");
    expect(feb2026.dueDate).toBe("2026-02-28");

    const feb2028 = computeReminderOccurrence(
      makeReminder({
        dueDate: "2028-01-31",
        lastCompletedCycle: "2028-01",
      }),
      "2028-02-10",
    );
    expect(feb2028.dueDate).toBe("2028-02-29");
  });

  it("handles yearly and one-time reminders cleanly", () => {
    const lease = makeReminder({
      title: "Lease renewal",
      repeat: "yearly",
      dueDate: "2026-08-01",
      lastCompletedCycle: "2026",
    });
    const nextYear = computeReminderOccurrence(lease, "2026-12-21");
    expect(nextYear.dueDate).toBe("2027-08-01");
    expect(nextYear.status).toBe("upcoming");

    const onceOpen = makeReminder({
      title: "Buy gas tank",
      repeat: "once",
      dueDate: "2026-12-21",
    });
    expect(computeReminderOccurrence(onceOpen, "2026-12-21").status).toBe("today");

    const onceDone = makeReminder({
      title: "Buy gas tank",
      repeat: "once",
      dueDate: "2026-12-21",
      lastCompletedCycle: "once",
    });
    expect(computeReminderOccurrence(onceDone, "2026-12-21").status).toBe("done");
  });

  it("only triggers push notifications when an uncompleted event is due strictly today", () => {
    const dueToday = makeReminder({ title: "Water bill", dueDate: "2026-12-17" });
    const overdue = makeReminder({ title: "Electricity bill", dueDate: "2026-12-13" });
    const upcoming = makeReminder({ title: "Wi-Fi", dueDate: "2026-12-25" });
    const doneToday = makeReminder({
      title: "Water bill",
      dueDate: "2026-12-17",
      lastCompletedCycle: "2026-12",
    });

    expect(isDueTodayForPush(dueToday, "2026-12-17")).toBe(true);
    expect(isDueTodayForPush(overdue, "2026-12-17")).toBe(false);
    expect(isDueTodayForPush(upcoming, "2026-12-17")).toBe(false);
    expect(isDueTodayForPush(doneToday, "2026-12-17")).toBe(false);
    expect(buildDueTodayPushMessage([], "Room 4B", "MMK")).toBeNull();

    const single = buildDueTodayPushMessage([dueToday], "Room 4B", "MMK");
    expect(single).toEqual({
      title: "Water bill",
      body: "Due today • 25,000 MMK • Room 4B",
    });
  });

  it("computes initial monthly due date and sorts overdue -> today -> upcoming -> done", () => {
    expect(computeInitialMonthlyDueDate(13, "2026-12-21", false)).toBe("2027-01-13");
    expect(computeInitialMonthlyDueDate(13, "2026-12-21", true)).toBe("2026-12-13");
    expect(computeInitialMonthlyDueDate(25, "2026-12-21", false)).toBe("2026-12-25");

    const sorted = sortOccurrences([
      computeReminderOccurrence(
        makeReminder({ id: "u", title: "Upcoming", dueDate: "2026-12-28" }),
        "2026-12-21",
      ),
      computeReminderOccurrence(
        makeReminder({ id: "d", title: "Done", repeat: "once", dueDate: "2026-12-10", lastCompletedCycle: "once" }),
        "2026-12-21",
      ),
      computeReminderOccurrence(
        makeReminder({ id: "t", title: "Today", dueDate: "2026-12-21" }),
        "2026-12-21",
      ),
      computeReminderOccurrence(
        makeReminder({ id: "o", title: "Overdue", dueDate: "2026-12-13" }),
        "2026-12-21",
      ),
    ]);
    expect(sorted.map((s) => s.reminder.id)).toEqual(["o", "t", "u", "d"]);
  });
});
