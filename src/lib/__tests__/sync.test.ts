import { describe, expect, it } from "vitest";
import { INITIAL_APP_STATE, type PersistedAppState } from "../db";
import { applyOperationLocally, mergeServerSnapshot } from "../syncEngine";
import { splitEqually } from "../../shared/money";
import type { RoomSnapshot, SyncOperation } from "../../shared/types";

describe("offline-first outbox reconciliation", () => {
  it("applies offline edits immediately and preserves mid-flight local ops on merge", () => {
    const room = {
      id: "r1",
      code: "AB12CD",
      name: "Room 4B",
      currency: "MMK" as const,
      hasPin: false,
      createdAt: 100,
      updatedAt: 100,
    };
    const m1 = { id: "m1", roomId: "r1", name: "Myat", active: true, createdAt: 100, updatedAt: 100 };
    const m2 = { id: "m2", roomId: "r1", name: "Kyaw", active: true, createdAt: 101, updatedAt: 101 };

    const op1: SyncOperation = {
      opId: "op-1",
      roomId: "r1",
      type: "UPSERT_EXPENSE",
      payload: {
        id: "e1",
        roomId: "r1",
        title: "Water",
        amount: 6000,
        payerId: "m1",
        date: "2026-12-20",
        category: "water",
        splitType: "equal",
        splits: splitEqually(6000, ["m1", "m2"]),
        createdAt: 200,
        updatedAt: 200,
      },
      createdAt: 200,
    };

    const op2MidFlight: SyncOperation = {
      opId: "op-2",
      roomId: "r1",
      type: "UPSERT_EXPENSE",
      payload: {
        id: "e2",
        roomId: "r1",
        title: "Snacks",
        amount: 4000,
        payerId: "m2",
        date: "2026-12-21",
        category: "food",
        splitType: "equal",
        splits: splitEqually(4000, ["m1", "m2"]),
        createdAt: 300,
        updatedAt: 300,
      },
      createdAt: 300,
    };

    let state: PersistedAppState = {
      ...INITIAL_APP_STATE,
      room,
      members: [m1, m2],
      currentMemberId: "m1",
    };

    state = { ...applyOperationLocally(state, op1), outbox: [op1] };
    state = { ...applyOperationLocally(state, op2MidFlight), outbox: [op1, op2MidFlight] };
    expect(state.expenses).toHaveLength(2);

    // Server acks op-1 and also returns a roommate's expense e-remote
    const serverSnapshot: RoomSnapshot = {
      room,
      members: [m1, m2],
      expenses: [
        op1.payload,
        {
          id: "e-remote",
          roomId: "r1",
          title: "Wi-Fi",
          amount: 30000,
          payerId: "m2",
          date: "2026-12-19",
          category: "utilities",
          splitType: "equal",
          splits: splitEqually(30000, ["m1", "m2"]),
          createdAt: 150,
          updatedAt: 150,
        },
      ],
      settlements: [],
      reminders: [],
      serverTime: 400,
    };

    const merged = mergeServerSnapshot(state, serverSnapshot, ["op-1"]);
    expect(merged.outbox.map((o) => o.opId)).toEqual(["op-2"]);
    expect(merged.expenses.map((e) => e.id).sort()).toEqual(["e-remote", "e1", "e2"]);
    expect(merged.lastSyncedAt).toBe(400);
  });
});
