import { useCallback, useEffect, useRef, useState } from "react";
import { todayInYangon } from "../shared/payday";
import { computeReminderOccurrence } from "../shared/reminders";
import type {
  CurrencyCode,
  ExpenseCategory,
  ExpenseSplit,
  PaydaySettings,
  Reminder,
  ReminderRepeat,
  Room,
  RoomSnapshot,
  SplitType,
  SyncOperation,
} from "../shared/types";
import {
  INITIAL_APP_STATE,
  loadPersistedState,
  savePersistedState,
  type PersistedAppState,
} from "./db";
import {
  ApiError,
  apiFetchHolidays,
  apiFetchRoom,
  apiSyncRoom,
  applyOperationLocally,
  createLocalExpense,
  createLocalMember,
  createLocalReminder,
  createLocalSettlement,
  generateLocalRoomCode,
  mergeServerSnapshot,
} from "./syncEngine";

const HOLIDAY_SYNC_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type SyncStateKind = "idle" | "syncing" | "error";

export interface ToastMessage {
  id: number;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function useRoomTab() {
  const [state, setState] = useState<PersistedAppState>(INITIAL_APP_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [syncStatus, setSyncStatus] = useState<SyncStateKind>("idle");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isSyncingHolidays, setIsSyncingHolidays] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const stateRef = useRef<PersistedAppState>(state);
  stateRef.current = state;

  const syncInFlightRef = useRef<boolean>(false);
  const syncQueuedRef = useRef<boolean>(false);

  const showToast = useCallback(
    (text: string, action?: { label: string; onClick: () => void }) => {
      const id = Date.now();
      setToast({
        id,
        text,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
      window.setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, action ? 4500 : 2800);
    },
    [],
  );

  const commitState = useCallback(
    (updater: (prev: PersistedAppState) => PersistedAppState) => {
      setState((prev) => {
        const next = updater(prev);
        stateRef.current = next;
        void savePersistedState(next);
        return next;
      });
    },
    [],
  );

  const syncNow = useCallback(
    async (options?: { silent?: boolean }) => {
      const current = stateRef.current;
      if (!current.room) return false;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (!options?.silent) showToast("Offline • Changes saved locally");
        return false;
      }

      if (syncInFlightRef.current) {
        syncQueuedRef.current = true;
        return false;
      }

      syncInFlightRef.current = true;
      setSyncStatus("syncing");
      setSyncError(null);

      try {
        const snapshotRequestState = stateRef.current;
        const response = await apiSyncRoom(snapshotRequestState);
        commitState((latest) =>
          mergeServerSnapshot(latest, response.snapshot, response.ackedOpIds),
        );
        setSyncStatus("idle");
        if (!options?.silent) {
          const uploaded = response.ackedOpIds.length;
          showToast(uploaded > 0 ? `Synced (${uploaded} uploaded)` : "Refreshed");
        }
        return true;
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.code === "INVALID_PIN" || err.code === "PIN_REQUIRED"
              ? "Room PIN required"
              : err.code === "ROOM_NOT_FOUND"
                ? "Room not found on server"
                : "Sync failed"
            : "Offline • Will retry when online";
        setSyncStatus("error");
        setSyncError(msg);
        if (!options?.silent) showToast(msg);
        return false;
      } finally {
        syncInFlightRef.current = false;
        if (syncQueuedRef.current) {
          syncQueuedRef.current = false;
          void syncNow({ silent: true });
        }
      }
    },
    [commitState, showToast],
  );

  const syncHolidays = useCallback(
    async (force = false, silent = false) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (!silent) showToast("Offline • Using cached holidays");
        return false;
      }
      setIsSyncingHolidays(true);
      try {
        const data = await apiFetchHolidays(force);
        commitState((prev) => ({
          ...prev,
          holidayCache: {
            holidays: data.holidays,
            syncedAt: data.syncedAt ?? Date.now(),
            source: data.source,
          },
        }));
        if (!silent) {
          showToast(`Synced ${Object.keys(data.holidays).length} holidays`);
        }
        return true;
      } catch {
        if (!silent) showToast("Holiday sync failed • Using cache");
        return false;
      } finally {
        setIsSyncingHolidays(false);
      }
    },
    [commitState, showToast],
  );

  // Hydrate offline IndexedDB state on mount
  useEffect(() => {
    let active = true;
    void loadPersistedState().then((loaded) => {
      if (!active) return;
      stateRef.current = loaded;
      setState(loaded);
      setHydrated(true);

      if (typeof navigator !== "undefined" && navigator.onLine) {
        if (loaded.room) {
          void syncNow({ silent: true });
        }
        const staleHolidays =
          !loaded.holidayCache.syncedAt ||
          Date.now() - loaded.holidayCache.syncedAt > HOLIDAY_SYNC_TTL_MS;
        if (staleHolidays) {
          void syncHolidays(false, true);
        }
      }
    });
    return () => {
      active = false;
    };
  }, [syncNow, syncHolidays]);

  // Listen to online/offline & foreground visibility events for auto-upload & refresh
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (stateRef.current.room) {
        void syncNow({ silent: false });
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        navigator.onLine &&
        stateRef.current.room
      ) {
        void syncNow({ silent: true });
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [syncNow]);

  const enqueueAndApply = useCallback(
    (op: SyncOperation) => {
      commitState((prev) => {
        const applied = applyOperationLocally(prev, op);
        return {
          ...applied,
          outbox: [...applied.outbox, op],
        };
      });
      if (typeof navigator !== "undefined" && navigator.onLine) {
        void syncNow({ silent: true });
      }
    },
    [commitState, syncNow],
  );

  const createRoom = useCallback(
    async (params: {
      name: string;
      currency: CurrencyCode;
      pin?: string;
      creatorName: string;
      otherMemberNames: string[];
    }) => {
      const now = Date.now();
      const roomId = crypto.randomUUID();
      const code = generateLocalRoomCode();
      const cleanPin = params.pin?.trim() || null;

      const cleanCreator = params.creatorName.trim();
      if (!cleanCreator) {
        throw new Error("Enter your name");
      }

      const uniqueNames: string[] = [cleanCreator];
      for (const raw of params.otherMemberNames) {
        const clean = raw.trim();
        if (
          clean &&
          !uniqueNames.some((n) => n.toLowerCase() === clean.toLowerCase())
        ) {
          uniqueNames.push(clean);
        }
      }

      const room: Room = {
        id: roomId,
        code,
        name: params.name.trim() || "My Apartment",
        currency: params.currency,
        hasPin: Boolean(cleanPin),
        createdAt: now,
        updatedAt: now,
      };

      const members = uniqueNames.map((n, idx) =>
        createLocalMember(roomId, n, now + idx),
      );

      commitState((prev) => ({
        ...prev,
        room,
        roomPin: cleanPin,
        needsBootstrap: true,
        currentMemberId: members[0].id,
        members,
        expenses: [],
        settlements: [],
        reminders: [],
        outbox: [],
        lastSyncedAt: null,
      }));

      if (typeof navigator !== "undefined" && navigator.onLine) {
        await syncNow({ silent: true });
      } else {
        showToast("Created offline • Will upload when online");
      }
    },
    [commitState, syncNow, showToast],
  );

  const lookupRoom = useCallback(
    async (params: { code: string; pin?: string }): Promise<RoomSnapshot> => {
      const cleanCode = params.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (cleanCode.length < 4) {
        throw new Error("Enter a valid room code");
      }
      const cleanPin = params.pin?.trim() || null;
      return apiFetchRoom(cleanCode, cleanPin);
    },
    [],
  );

  const completeJoinRoom = useCallback(
    async (params: {
      snapshot: RoomSnapshot;
      pin?: string;
      memberId?: string;
      newMemberName?: string;
    }) => {
      const { snapshot } = params;
      const cleanPin = params.pin?.trim() || null;

      let chosenMemberId = params.memberId ?? null;
      let extraMember = null;
      let pendingOp: SyncOperation | null = null;

      if (!chosenMemberId && params.newMemberName?.trim()) {
        const created = createLocalMember(snapshot.room.id, params.newMemberName.trim());
        extraMember = created;
        chosenMemberId = created.id;
        pendingOp = {
          opId: crypto.randomUUID(),
          roomId: snapshot.room.id,
          type: "UPSERT_MEMBER",
          payload: created,
          createdAt: created.createdAt,
        };
      }

      if (!chosenMemberId) {
        throw new Error("Select your name");
      }

      const members = extraMember
        ? [...snapshot.members, extraMember]
        : snapshot.members;

      commitState((prev) => ({
        ...prev,
        room: snapshot.room,
        roomPin: cleanPin,
        needsBootstrap: false,
        currentMemberId: chosenMemberId,
        members,
        expenses: snapshot.expenses,
        settlements: snapshot.settlements,
        reminders: Array.isArray(snapshot.reminders) ? snapshot.reminders : [],
        outbox: pendingOp ? [pendingOp] : [],
        lastSyncedAt: snapshot.serverTime,
      }));

      if (typeof window !== "undefined" && window.location.search) {
        window.history.replaceState({}, "", window.location.pathname);
      }

      if (pendingOp && typeof navigator !== "undefined" && navigator.onLine) {
        await syncNow({ silent: true });
      }

      showToast(`Joined ${snapshot.room.name}`);
    },
    [commitState, syncNow, showToast],
  );

  const leaveRoom = useCallback(() => {
    commitState((prev) => ({
      ...prev,
      room: null,
      roomPin: null,
      needsBootstrap: false,
      currentMemberId: null,
      members: [],
      expenses: [],
      settlements: [],
      reminders: [],
      outbox: [],
      lastSyncedAt: null,
    }));
    setSyncStatus("idle");
    setSyncError(null);
  }, [commitState]);

  const setCurrentMemberId = useCallback(
    (memberId: string) => {
      commitState((prev) => ({ ...prev, currentMemberId: memberId }));
    },
    [commitState],
  );

  const updateRoomInfo = useCallback(
    (params: { name: string; currency: CurrencyCode }) => {
      const room = stateRef.current.room;
      if (!room) return;
      const now = Date.now();
      enqueueAndApply({
        opId: crypto.randomUUID(),
        roomId: room.id,
        type: "UPDATE_ROOM",
        payload: {
          name: params.name.trim() || room.name,
          currency: params.currency,
          updatedAt: now,
        },
        createdAt: now,
      });
    },
    [enqueueAndApply],
  );

  const addMember = useCallback(
    (name: string) => {
      const room = stateRef.current.room;
      if (!room || !name.trim()) return;
      const member = createLocalMember(room.id, name);
      enqueueAndApply({
        opId: crypto.randomUUID(),
        roomId: room.id,
        type: "UPSERT_MEMBER",
        payload: member,
        createdAt: member.createdAt,
      });
    },
    [enqueueAndApply],
  );

  const updateMember = useCallback(
    (memberId: string, patch: { name?: string; active?: boolean }) => {
      const room = stateRef.current.room;
      const existing = stateRef.current.members.find((m) => m.id === memberId);
      if (!room || !existing) return;
      const now = Date.now();
      const updated = {
        ...existing,
        name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
        active: patch.active !== undefined ? patch.active : existing.active,
        updatedAt: now,
      };
      enqueueAndApply({
        opId: crypto.randomUUID(),
        roomId: room.id,
        type: "UPSERT_MEMBER",
        payload: updated,
        createdAt: now,
      });
    },
    [enqueueAndApply],
  );

  const saveExpense = useCallback(
    (params: {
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
    }) => {
      const room = stateRef.current.room;
      if (!room) return;
      const expense = createLocalExpense({
        id: params.id,
        createdAt: params.createdAt,
        roomId: room.id,
        title: params.title.trim(),
        amount: params.amount,
        payerId: params.payerId,
        date: params.date || todayInYangon(),
        category: params.category,
        splitType: params.splitType,
        splits: params.splits,
        note: params.note?.trim() || undefined,
      });
      enqueueAndApply({
        opId: crypto.randomUUID(),
        roomId: room.id,
        type: "UPSERT_EXPENSE",
        payload: expense,
        createdAt: expense.updatedAt,
      });
      showToast(params.id ? "Expense updated" : "Expense added");
    },
    [enqueueAndApply, showToast],
  );

  const deleteExpense = useCallback(
    (expenseId: string) => {
      const room = stateRef.current.room;
      if (!room) return;
      const now = Date.now();
      enqueueAndApply({
        opId: crypto.randomUUID(),
        roomId: room.id,
        type: "DELETE_EXPENSE",
        payload: { id: expenseId, deletedAt: now, updatedAt: now },
        createdAt: now,
      });
      showToast("Expense removed");
    },
    [enqueueAndApply, showToast],
  );

  const recordSettlement = useCallback(
    (params: {
      fromMemberId: string;
      toMemberId: string;
      amount: number;
      date?: string;
      note?: string;
    }) => {
      const room = stateRef.current.room;
      if (!room) return;
      const settlement = createLocalSettlement({
        roomId: room.id,
        fromMemberId: params.fromMemberId,
        toMemberId: params.toMemberId,
        amount: params.amount,
        date: params.date || todayInYangon(),
        note: params.note?.trim() || undefined,
      });
      enqueueAndApply({
        opId: crypto.randomUUID(),
        roomId: room.id,
        type: "UPSERT_SETTLEMENT",
        payload: settlement,
        createdAt: settlement.updatedAt,
      });
      showToast("Payment recorded");
    },
    [enqueueAndApply, showToast],
  );

  const deleteSettlement = useCallback(
    (settlementId: string) => {
      const room = stateRef.current.room;
      if (!room) return;
      const now = Date.now();
      enqueueAndApply({
        opId: crypto.randomUUID(),
        roomId: room.id,
        type: "DELETE_SETTLEMENT",
        payload: { id: settlementId, deletedAt: now, updatedAt: now },
        createdAt: now,
      });
      showToast("Payment removed");
    },
    [enqueueAndApply, showToast],
  );

  const saveReminder = useCallback(
    (params: {
      id?: string;
      createdAt?: number;
      title: string;
      repeat: ReminderRepeat;
      dueDate: string;
      amount?: number | null;
      lastCompletedCycle?: string | null;
      lastCompletedBy?: string | null;
      lastCompletedAt?: number | null;
    }) => {
      const room = stateRef.current.room;
      if (!room) return;
      const reminder = createLocalReminder({
        id: params.id,
        createdAt: params.createdAt,
        roomId: room.id,
        title: params.title.trim(),
        repeat: params.repeat,
        dueDate: params.dueDate,
        amount: params.amount ?? null,
        lastCompletedCycle: params.lastCompletedCycle ?? null,
        lastCompletedBy: params.lastCompletedBy ?? null,
        lastCompletedAt: params.lastCompletedAt ?? null,
      });
      enqueueAndApply({
        opId: crypto.randomUUID(),
        roomId: room.id,
        type: "UPSERT_REMINDER",
        payload: reminder,
        createdAt: reminder.updatedAt,
      });
      showToast(params.id ? "Event updated" : "Event added");
    },
    [enqueueAndApply, showToast],
  );

  const markReminderDone = useCallback(
    (reminder: Reminder) => {
      const room = stateRef.current.room;
      if (!room) return;
      const occ = computeReminderOccurrence(reminder, todayInYangon());
      const now = Date.now();
      const prevCycle = reminder.lastCompletedCycle ?? null;
      const prevBy = reminder.lastCompletedBy ?? null;
      const prevAt = reminder.lastCompletedAt ?? null;

      const updated: Reminder = {
        ...reminder,
        lastCompletedCycle: occ.cycleKey,
        lastCompletedBy: stateRef.current.currentMemberId,
        lastCompletedAt: now,
        updatedAt: now,
      };
      enqueueAndApply({
        opId: crypto.randomUUID(),
        roomId: room.id,
        type: "UPSERT_REMINDER",
        payload: updated,
        createdAt: now,
      });

      showToast(`Done: ${reminder.title}`, {
        label: "Undo",
        onClick: () => {
          const undoNow = Date.now();
          enqueueAndApply({
            opId: crypto.randomUUID(),
            roomId: room.id,
            type: "UPSERT_REMINDER",
            payload: {
              ...updated,
              lastCompletedCycle: prevCycle,
              lastCompletedBy: prevBy,
              lastCompletedAt: prevAt,
              updatedAt: undoNow,
            },
            createdAt: undoNow,
          });
          showToast("Undone");
        },
      });
    },
    [enqueueAndApply, showToast],
  );

  const reopenReminder = useCallback(
    (reminder: Reminder) => {
      const room = stateRef.current.room;
      if (!room) return;
      const now = Date.now();
      const updated: Reminder = {
        ...reminder,
        lastCompletedCycle: null,
        lastCompletedBy: null,
        lastCompletedAt: null,
        updatedAt: now,
      };
      enqueueAndApply({
        opId: crypto.randomUUID(),
        roomId: room.id,
        type: "UPSERT_REMINDER",
        payload: updated,
        createdAt: now,
      });
      showToast("Reopened");
    },
    [enqueueAndApply, showToast],
  );

  const deleteReminder = useCallback(
    (reminderId: string) => {
      const room = stateRef.current.room;
      if (!room) return;
      const now = Date.now();
      enqueueAndApply({
        opId: crypto.randomUUID(),
        roomId: room.id,
        type: "DELETE_REMINDER",
        payload: { id: reminderId, deletedAt: now, updatedAt: now },
        createdAt: now,
      });
      showToast("Event deleted");
    },
    [enqueueAndApply, showToast],
  );

  const updatePaydaySettings = useCallback(
    (updater: (prev: PaydaySettings) => PaydaySettings) => {
      commitState((prev) => ({
        ...prev,
        paydaySettings: updater(prev.paydaySettings),
      }));
    },
    [commitState],
  );

  return {
    state,
    hydrated,
    isOnline,
    syncStatus,
    syncError,
    isSyncingHolidays,
    toast,
    showToast,
    syncNow,
    syncHolidays,
    createRoom,
    lookupRoom,
    completeJoinRoom,
    leaveRoom,
    setCurrentMemberId,
    updateRoomInfo,
    addMember,
    updateMember,
    saveExpense,
    deleteExpense,
    recordSettlement,
    deleteSettlement,
    saveReminder,
    markReminderDone,
    reopenReminder,
    deleteReminder,
    updatePaydaySettings,
  };
}
