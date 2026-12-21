export type CurrencyCode = "MMK" | "THB" | "SGD" | "USD";

export type ExpenseCategory =
  | "groceries"
  | "utilities"
  | "water"
  | "rent"
  | "supplies"
  | "food"
  | "other";

export type SplitType = "equal" | "custom" | "weighted";

export interface ExpenseSplit {
  memberId: string;
  amount: number;
  weight?: number;
}

export interface Room {
  id: string;
  code: string;
  name: string;
  currency: CurrencyCode;
  hasPin: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Member {
  id: string;
  roomId: string;
  name: string;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Expense {
  id: string;
  roomId: string;
  title: string;
  amount: number;
  payerId: string;
  /** ISO YYYY-MM-DD */
  date: string;
  category: ExpenseCategory;
  splitType: SplitType;
  splits: ExpenseSplit[];
  note?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface Settlement {
  id: string;
  roomId: string;
  fromMemberId: string;
  toMemberId: string;
  amount: number;
  /** ISO YYYY-MM-DD */
  date: string;
  note?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export type ReminderRepeat = "monthly" | "once" | "yearly";

export interface Reminder {
  id: string;
  roomId: string;
  title: string;
  repeat: ReminderRepeat;
  /** Anchor ISO YYYY-MM-DD */
  dueDate: string;
  /** Optional estimated amount in minor currency units */
  amount?: number | null;
  /**
   * Latest completed cycle:
   * - monthly: "YYYY-MM"
   * - yearly: "YYYY"
   * - once: "once"
   */
  lastCompletedCycle?: string | null;
  lastCompletedBy?: string | null;
  lastCompletedAt?: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface RoomSnapshot {
  room: Room;
  members: Member[];
  expenses: Expense[];
  settlements: Settlement[];
  reminders: Reminder[];
  serverTime: number;
}

export type SyncOperation =
  | {
      opId: string;
      roomId: string;
      type: "UPDATE_ROOM";
      payload: {
        name: string;
        currency: CurrencyCode;
        updatedAt: number;
      };
      createdAt: number;
    }
  | {
      opId: string;
      roomId: string;
      type: "UPSERT_MEMBER";
      payload: Member;
      createdAt: number;
    }
  | {
      opId: string;
      roomId: string;
      type: "UPSERT_EXPENSE";
      payload: Expense;
      createdAt: number;
    }
  | {
      opId: string;
      roomId: string;
      type: "DELETE_EXPENSE";
      payload: {
        id: string;
        deletedAt: number;
        updatedAt: number;
      };
      createdAt: number;
    }
  | {
      opId: string;
      roomId: string;
      type: "UPSERT_SETTLEMENT";
      payload: Settlement;
      createdAt: number;
    }
  | {
      opId: string;
      roomId: string;
      type: "DELETE_SETTLEMENT";
      payload: {
        id: string;
        deletedAt: number;
        updatedAt: number;
      };
      createdAt: number;
    }
  | {
      opId: string;
      roomId: string;
      type: "UPSERT_REMINDER";
      payload: Reminder;
      createdAt: number;
    }
  | {
      opId: string;
      roomId: string;
      type: "DELETE_REMINDER";
      payload: {
        id: string;
        deletedAt: number;
        updatedAt: number;
      };
      createdAt: number;
    };

export interface BootstrapRoomPayload {
  room: Room;
  pin?: string;
  members: Member[];
}

export interface SyncRequest {
  bootstrapRoom?: BootstrapRoomPayload;
  operations: SyncOperation[];
}

export interface SyncResponse {
  ackedOpIds: string[];
  snapshot: RoomSnapshot;
  serverTime: number;
}

export type ShiftRule = "backward" | "forward" | "none";

export interface PaydaySettings {
  paydayDay: number;
  isLastDayOfMonth: boolean;
  shiftRule: ShiftRule;
  skipWeekends: boolean;
  skipPublicHolidays: boolean;
}

export interface HolidayApiResponse {
  holidays: Record<string, string>;
  syncedAt: number | null;
  source: "google_ics" | "cache" | "bundled_fallback";
}

export interface PushConfigResponse {
  enabled: boolean;
  publicKey: string | null;
}
