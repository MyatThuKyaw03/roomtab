import { BUNDLED_MYANMAR_HOLIDAYS } from "../shared/bundledHolidays";
import { DEFAULT_PAYDAY_SETTINGS } from "../shared/payday";
import type {
  Expense,
  Member,
  PaydaySettings,
  Reminder,
  Room,
  Settlement,
  SyncOperation,
} from "../shared/types";

export interface LocalHolidayCache {
  holidays: Record<string, string>;
  syncedAt: number | null;
  source: "google_ics" | "cache" | "bundled_fallback";
}

export interface PersistedAppState {
  room: Room | null;
  roomPin: string | null;
  needsBootstrap: boolean;
  currentMemberId: string | null;
  members: Member[];
  expenses: Expense[];
  settlements: Settlement[];
  reminders: Reminder[];
  outbox: SyncOperation[];
  lastSyncedAt: number | null;
  paydaySettings: PaydaySettings;
  holidayCache: LocalHolidayCache;
}

export const INITIAL_APP_STATE: PersistedAppState = {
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
  paydaySettings: DEFAULT_PAYDAY_SETTINGS,
  holidayCache: {
    holidays: BUNDLED_MYANMAR_HOLIDAYS,
    syncedAt: null,
    source: "bundled_fallback",
  },
};

const DB_NAME = "roomtab_offline_db";
const DB_VERSION = 1;
const STORE_NAME = "kv";
const STATE_KEY = "app_state_v1";
const FALLBACK_LS_KEY = "roomtab_app_state_v1";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

function hydrateState(raw: Partial<PersistedAppState> | null | undefined): PersistedAppState {
  if (!raw) return { ...INITIAL_APP_STATE };
  const mergedSettings: PaydaySettings = {
    ...DEFAULT_PAYDAY_SETTINGS,
    ...(raw.paydaySettings ?? {}),
  };
  const mergedHolidays: LocalHolidayCache =
    raw.holidayCache && Object.keys(raw.holidayCache.holidays ?? {}).length > 0
      ? raw.holidayCache
      : INITIAL_APP_STATE.holidayCache;

  return {
    room: raw.room ?? null,
    roomPin: raw.roomPin ?? null,
    needsBootstrap: Boolean(raw.needsBootstrap),
    currentMemberId: raw.currentMemberId ?? null,
    members: Array.isArray(raw.members) ? raw.members : [],
    expenses: Array.isArray(raw.expenses) ? raw.expenses : [],
    settlements: Array.isArray(raw.settlements) ? raw.settlements : [],
    reminders: Array.isArray(raw.reminders) ? raw.reminders : [],
    outbox: Array.isArray(raw.outbox) ? raw.outbox : [],
    lastSyncedAt: raw.lastSyncedAt ?? null,
    paydaySettings: mergedSettings,
    holidayCache: mergedHolidays,
  };
}

export async function loadPersistedState(): Promise<PersistedAppState> {
  try {
    if (typeof indexedDB !== "undefined") {
      const db = await openDb();
      const result = await new Promise<Partial<PersistedAppState> | undefined>(
        (resolve, reject) => {
          const tx = db.transaction(STORE_NAME, "readonly");
          const req = tx.objectStore(STORE_NAME).get(STATE_KEY);
          req.onsuccess = () => resolve(req.result as Partial<PersistedAppState> | undefined);
          req.onerror = () => reject(req.error);
        },
      );
      db.close();
      if (result) return hydrateState(result);
    }
  } catch {
    // Fall back cleanly to localStorage
  }

  try {
    const raw = localStorage.getItem(FALLBACK_LS_KEY);
    if (raw) {
      return hydrateState(JSON.parse(raw) as Partial<PersistedAppState>);
    }
  } catch {
    // Ignore storage errors
  }

  return { ...INITIAL_APP_STATE };
}

export async function savePersistedState(state: PersistedAppState): Promise<void> {
  try {
    if (typeof indexedDB !== "undefined") {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(state, STATE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    }
  } catch {
    // Fall back to localStorage below
  }

  try {
    localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(state));
  } catch {
    // Quota or private-mode restriction
  }
}
