import type {
  Expense,
  HolidayApiResponse,
  Member,
  Reminder,
  RoomSnapshot,
  Settlement,
  SyncOperation,
  SyncRequest,
  SyncResponse,
} from "../shared/types";
import type { PersistedAppState } from "./db";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateLocalRoomCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  }
  return out;
}

/**
 * Pure reducer that applies a single offline/local SyncOperation onto local state.
 * Used both immediately when offline and when replaying un-acked ops on top of a
 * refreshed server snapshot!
 */
export function applyOperationLocally(
  state: PersistedAppState,
  op: SyncOperation,
): PersistedAppState {
  switch (op.type) {
    case "UPDATE_ROOM": {
      if (!state.room) return state;
      if (op.payload.updatedAt < state.room.updatedAt) return state;
      return {
        ...state,
        room: {
          ...state.room,
          name: op.payload.name,
          currency: op.payload.currency,
          updatedAt: op.payload.updatedAt,
        },
      };
    }

    case "UPSERT_MEMBER": {
      const next = upsertByTimestamp(state.members, op.payload);
      return { ...state, members: next };
    }

    case "UPSERT_EXPENSE": {
      const next = upsertByTimestamp(state.expenses, op.payload).sort(sortByDateDesc);
      return { ...state, expenses: next };
    }

    case "DELETE_EXPENSE": {
      const next = state.expenses.map((e) =>
        e.id === op.payload.id && e.updatedAt <= op.payload.updatedAt
          ? { ...e, deletedAt: op.payload.deletedAt, updatedAt: op.payload.updatedAt }
          : e,
      );
      return { ...state, expenses: next };
    }

    case "UPSERT_SETTLEMENT": {
      const next = upsertByTimestamp(state.settlements, op.payload).sort(sortByDateDesc);
      return { ...state, settlements: next };
    }

    case "DELETE_SETTLEMENT": {
      const next = state.settlements.map((s) =>
        s.id === op.payload.id && s.updatedAt <= op.payload.updatedAt
          ? { ...s, deletedAt: op.payload.deletedAt, updatedAt: op.payload.updatedAt }
          : s,
      );
      return { ...state, settlements: next };
    }

    case "UPSERT_REMINDER": {
      const next = upsertByTimestamp(state.reminders, op.payload);
      return { ...state, reminders: next };
    }

    case "DELETE_REMINDER": {
      const next = state.reminders.map((r) =>
        r.id === op.payload.id && r.updatedAt <= op.payload.updatedAt
          ? { ...r, deletedAt: op.payload.deletedAt, updatedAt: op.payload.updatedAt }
          : r,
      );
      return { ...state, reminders: next };
    }
  }
}

function upsertByTimestamp<T extends { id: string; updatedAt: number }>(
  list: T[],
  item: T,
): T[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx === -1) return [...list, item];
  if (item.updatedAt < list[idx].updatedAt) return list;
  const copy = [...list];
  copy[idx] = item;
  return copy;
}

function sortByDateDesc<T extends { date: string; createdAt: number }>(a: T, b: T): number {
  if (b.date !== a.date) return b.date.localeCompare(a.date);
  return b.createdAt - a.createdAt;
}

/**
 * Reconciles an authoritative server snapshot with any remaining un-acked local
 * operations (e.g. changes made mid-flight while a sync request was running).
 */
export function mergeServerSnapshot(
  currentState: PersistedAppState,
  snapshot: RoomSnapshot,
  ackedOpIds: string[],
): PersistedAppState {
  const ackedSet = new Set(ackedOpIds);
  const remainingOutbox = currentState.outbox.filter((op) => !ackedSet.has(op.opId));

  let merged: PersistedAppState = {
    ...currentState,
    room: snapshot.room,
    needsBootstrap: false,
    members: snapshot.members,
    expenses: [...snapshot.expenses].sort(sortByDateDesc),
    settlements: [...snapshot.settlements].sort(sortByDateDesc),
    reminders: Array.isArray(snapshot.reminders) ? snapshot.reminders : [],
    outbox: remainingOutbox,
    lastSyncedAt: snapshot.serverTime,
  };

  for (const pendingOp of remainingOutbox) {
    merged = applyOperationLocally(merged, pendingOp);
  }

  // Ensure currentMemberId stays valid if members changed
  if (
    merged.currentMemberId &&
    !merged.members.some((m) => m.id === merged.currentMemberId)
  ) {
    merged.currentMemberId = merged.members.find((m) => m.active)?.id ?? null;
  }

  return merged;
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function buildPinHeaders(pin: string | null): HeadersInit {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (pin && pin.trim()) {
    headers["X-Room-Pin"] = pin.trim();
  }
  return headers;
}

export async function apiFetchRoom(code: string, pin: string | null): Promise<RoomSnapshot> {
  const res = await fetch(`/api/rooms/${encodeURIComponent(code.trim().toUpperCase())}`, {
    method: "GET",
    headers: buildPinHeaders(pin),
  });
  const data = (await res.json().catch(() => ({}))) as RoomSnapshot & { error?: string };
  if (!res.ok) {
    throw new ApiError(res.status, data.error ?? `HTTP_${res.status}`);
  }
  return data;
}

export async function apiSyncRoom(state: PersistedAppState): Promise<SyncResponse> {
  if (!state.room) {
    throw new ApiError(400, "NO_ROOM");
  }

  const body: SyncRequest = {
    operations: state.outbox,
    ...(state.needsBootstrap
      ? {
          bootstrapRoom: {
            room: state.room,
            pin: state.roomPin ?? undefined,
            members: state.members,
          },
        }
      : {}),
  };

  const res = await fetch(
    `/api/rooms/${encodeURIComponent(state.room.code)}/sync`,
    {
      method: "POST",
      headers: buildPinHeaders(state.roomPin),
      body: JSON.stringify(body),
    },
  );

  const data = (await res.json().catch(() => ({}))) as SyncResponse & { error?: string };
  if (!res.ok) {
    throw new ApiError(res.status, data.error ?? `HTTP_${res.status}`);
  }
  return data;
}

export async function apiFetchHolidays(force = false): Promise<HolidayApiResponse> {
  const url = force ? "/api/holidays?force=1" : "/api/holidays";
  const res = await fetch(url, { method: "GET" });
  const data = (await res.json().catch(() => ({}))) as HolidayApiResponse & { error?: string };
  if (!res.ok || !data.holidays) {
    throw new ApiError(res.status, data.error ?? `HTTP_${res.status}`);
  }
  return data;
}

export function createLocalMember(roomId: string, name: string, now = Date.now()): Member {
  return {
    id: crypto.randomUUID(),
    roomId,
    name: name.trim(),
    active: true,
    createdAt: now,
    updatedAt: now,
  };
}

export function createLocalExpense(
  params: Omit<Expense, "id" | "createdAt" | "updatedAt" | "deletedAt"> & {
    id?: string;
    createdAt?: number;
  },
): Expense {
  const now = Date.now();
  return {
    ...params,
    id: params.id ?? crypto.randomUUID(),
    createdAt: params.createdAt ?? now,
    updatedAt: now,
    deletedAt: null,
  };
}

export function createLocalSettlement(
  params: Omit<Settlement, "id" | "createdAt" | "updatedAt" | "deletedAt"> & {
    id?: string;
    createdAt?: number;
  },
): Settlement {
  const now = Date.now();
  return {
    ...params,
    id: params.id ?? crypto.randomUUID(),
    createdAt: params.createdAt ?? now,
    updatedAt: now,
    deletedAt: null,
  };
}

export function createLocalReminder(
  params: Omit<Reminder, "id" | "createdAt" | "updatedAt" | "deletedAt"> & {
    id?: string;
    createdAt?: number;
  },
): Reminder {
  const now = Date.now();
  return {
    ...params,
    id: params.id ?? crypto.randomUUID(),
    createdAt: params.createdAt ?? now,
    updatedAt: now,
    deletedAt: null,
  };
}
