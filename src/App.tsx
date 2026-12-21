import { useEffect, useMemo, useState } from "react";
import {
  Bell,
  CalendarDays,
  CloudOff,
  History,
  RefreshCw,
  Settings,
  Wallet,
} from "lucide-react";
import { EventsTab } from "./components/EventsTab";
import { ExpenseModal } from "./components/ExpenseModal";
import { HistoryTab } from "./components/HistoryTab";
import { OnboardingView } from "./components/OnboardingView";
import { PaydayTab } from "./components/PaydayTab";
import { ReminderModal } from "./components/ReminderModal";
import { RoomSettingsModal } from "./components/RoomSettingsModal";
import { SettleModal } from "./components/SettleModal";
import { SplitTab } from "./components/SplitTab";
import { useRoomTab, type ToastMessage } from "./lib/useRoomTab";
import {
  formatIsoDateShort,
  getNextPayday,
  todayInYangon,
} from "./shared/payday";
import { computeReminderOccurrence } from "./shared/reminders";
import {
  calculateMonthSpend,
  calculateRoomBalances,
  formatChatSummary,
  simplifyDebts,
  type TransferInstruction,
} from "./shared/settlement";
import type { Expense, Reminder } from "./shared/types";

type AppTab = "split" | "events" | "history" | "payday";

export default function App() {
  const {
    state,
    hydrated,
    isOnline,
    syncStatus,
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
  } = useRoomTab();

  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    if (typeof window !== "undefined" && window.location.hash === "#events") {
      return "events";
    }
    return "split";
  });
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [showSettleModal, setShowSettleModal] = useState(false);
  const [suggestedTransfer, setSuggestedTransfer] =
    useState<TransferInstruction | null>(null);
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [editingReminder, setEditingReminder] = useState<Reminder | null>(null);
  const [showRoomSettings, setShowRoomSettings] = useState(false);

  // Navigate to Events tab if opened from a push notification (#events)
  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash === "#events") {
        setActiveTab("events");
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const initialJoinCode = useMemo(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    return (params.get("join") ?? "").toUpperCase();
  }, []);

  const today = todayInYangon();
  const currentYearMonth = today.slice(0, 7);
  const monthLabel = useMemo(() => {
    const [y, m] = currentYearMonth.split("-").map(Number);
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      month: "short",
      year: "numeric",
    }).format(new Date(Date.UTC(y, m - 1, 1)));
  }, [currentYearMonth]);

  const paydayCountdown = useMemo(
    () =>
      getNextPayday(state.holidayCache.holidays, state.paydaySettings, today),
    [state.holidayCache.holidays, state.paydaySettings, today],
  );

  const dueEventsBadgeCount = useMemo(() => {
    return state.reminders
      .filter((r) => r.deletedAt == null)
      .map((r) => computeReminderOccurrence(r, today))
      .filter((o) => o.status === "overdue" || o.status === "today").length;
  }, [state.reminders, today]);

  const balances = useMemo(
    () =>
      calculateRoomBalances(state.members, state.expenses, state.settlements),
    [state.members, state.expenses, state.settlements],
  );

  const transfers = useMemo(() => simplifyDebts(balances), [balances]);

  const monthSpend = useMemo(
    () => calculateMonthSpend(state.expenses, currentYearMonth).total,
    [state.expenses, currentYearMonth],
  );

  const recentExpenses = useMemo(
    () => state.expenses.filter((e) => e.deletedAt == null).slice(0, 5),
    [state.expenses],
  );

  if (!hydrated) {
    return (
      <div className="min-h-dvh flex items-center justify-center text-sm text-muted">
        RoomTab
      </div>
    );
  }

  if (!state.room) {
    return (
      <>
        <OnboardingView
          initialJoinCode={initialJoinCode}
          isOnline={isOnline}
          onCreateRoom={createRoom}
          onLookupRoom={lookupRoom}
          onCompleteJoin={completeJoinRoom}
        />
        {toast && <ToastBanner toast={toast} />}
      </>
    );
  }

  const room = state.room;
  const pendingCount = state.outbox.length + (state.needsBootstrap ? 1 : 0);

  const handleCopySummary = async () => {
    const text = formatChatSummary({
      roomName: room.name,
      currency: room.currency,
      balances,
      transfers,
      monthSpend,
      monthLabel,
    });
    try {
      await navigator.clipboard.writeText(text);
      showToast("Summary copied");
    } catch {
      showToast("Copy unavailable");
    }
  };

  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col">
      {/* Minimal Sticky Header */}
      <header className="sticky top-0 z-20 bg-surface/90 backdrop-blur-md safe-top px-5 pt-3 pb-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <h1 className="text-xl font-bold tracking-tight truncate">
            {room.name}
          </h1>
          <button
            type="button"
            onClick={() => setActiveTab("payday")}
            className="px-2.5 py-0.5 rounded-full bg-subtle text-ink text-[11px] font-semibold shrink-0"
          >
            {paydayCountdown.isPaydayToday
              ? "PAYDAY"
              : `${paydayCountdown.daysRemaining}d • ${formatIsoDateShort(paydayCountdown.payday.adjustedDate)}`}
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void syncNow({ silent: false })}
            disabled={syncStatus === "syncing"}
            aria-label="Sync now"
            className={`h-9 px-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition ${
              !isOnline
                ? "bg-accent-soft text-accent"
                : pendingCount > 0
                  ? "bg-accent-soft text-accent"
                  : "bg-subtle text-muted hover:text-ink"
            }`}
          >
            {!isOnline ? (
              <CloudOff className="w-3.5 h-3.5" />
            ) : (
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  syncStatus === "syncing" ? "animate-spin" : ""
                }`}
              />
            )}
            {pendingCount > 0 ? `${pendingCount}` : !isOnline ? "Offline" : ""}
          </button>

          <button
            type="button"
            onClick={() => setShowRoomSettings(true)}
            aria-label="Room settings"
            className="w-9 h-9 rounded-xl bg-subtle text-ink flex items-center justify-center"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 px-5 pt-2">
        {activeTab === "split" && (
          <SplitTab
            currency={room.currency}
            currentMemberId={state.currentMemberId}
            members={state.members}
            balances={balances}
            transfers={transfers}
            monthSpend={monthSpend}
            monthLabel={monthLabel}
            recentExpenses={recentExpenses}
            onAddExpense={() => {
              setEditingExpense(null);
              setShowExpenseModal(true);
            }}
            onEditExpense={(expense) => {
              setEditingExpense(expense);
              setShowExpenseModal(true);
            }}
            onPayTransfer={(transfer) => {
              setSuggestedTransfer(transfer);
              setShowSettleModal(true);
            }}
            onOpenManualSettle={() => {
              setSuggestedTransfer(null);
              setShowSettleModal(true);
            }}
            onCopySummary={() => void handleCopySummary()}
            onSeeAllHistory={() => setActiveTab("history")}
          />
        )}

        {activeTab === "events" && (
          <EventsTab
            roomCode={room.code}
            roomPin={state.roomPin}
            currency={room.currency}
            currentMemberId={state.currentMemberId}
            members={state.members}
            reminders={state.reminders}
            isOnline={isOnline}
            onAddReminder={() => {
              setEditingReminder(null);
              setShowReminderModal(true);
            }}
            onEditReminder={(reminder) => {
              setEditingReminder(reminder);
              setShowReminderModal(true);
            }}
            onMarkDone={markReminderDone}
            onReopen={reopenReminder}
            onNotify={showToast}
          />
        )}

        {activeTab === "history" && (
          <HistoryTab
            currency={room.currency}
            currentMemberId={state.currentMemberId}
            members={state.members}
            expenses={state.expenses}
            settlements={state.settlements}
            onEditExpense={(expense) => {
              setEditingExpense(expense);
              setShowExpenseModal(true);
            }}
            onDeleteSettlement={deleteSettlement}
          />
        )}

        {activeTab === "payday" && (
          <PaydayTab
            settings={state.paydaySettings}
            holidayCache={state.holidayCache}
            isSyncingHolidays={isSyncingHolidays}
            onSyncHolidays={() => void syncHolidays(true, false)}
            onUpdateSettings={updatePaydaySettings}
          />
        )}
      </main>

      {/* Bottom Tab Navigation (4 clean tabs) */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur-md border-t border-border safe-bottom">
        <div className="max-w-md mx-auto grid grid-cols-4 h-16">
          {(
            [
              ["split", "Split", Wallet, 0],
              ["events", "Events", Bell, dueEventsBadgeCount],
              ["history", "History", History, 0],
              ["payday", "Payday", CalendarDays, 0],
            ] as const
          ).map(([id, label, Icon, badgeCount]) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center justify-center gap-1 transition ${
                  active ? "text-ink" : "text-muted hover:text-ink"
                }`}
              >
                <span className="relative">
                  <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 1.9} />
                  {badgeCount > 0 && (
                    <span className="absolute -top-1 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-danger text-white text-[10px] font-bold flex items-center justify-center leading-none">
                      {badgeCount}
                    </span>
                  )}
                </span>
                <span className="text-[11px] font-semibold">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      {showExpenseModal && (
        <ExpenseModal
          currency={room.currency}
          members={state.members}
          defaultPayerId={state.currentMemberId}
          editingExpense={editingExpense}
          onClose={() => {
            setShowExpenseModal(false);
            setEditingExpense(null);
          }}
          onSave={saveExpense}
          onDelete={deleteExpense}
        />
      )}

      {showSettleModal && (
        <SettleModal
          currency={room.currency}
          currentMemberId={state.currentMemberId}
          members={state.members}
          suggestedTransfer={suggestedTransfer}
          onClose={() => {
            setShowSettleModal(false);
            setSuggestedTransfer(null);
          }}
          onConfirm={recordSettlement}
        />
      )}

      {showReminderModal && (
        <ReminderModal
          currency={room.currency}
          editingReminder={editingReminder}
          onClose={() => {
            setShowReminderModal(false);
            setEditingReminder(null);
          }}
          onSave={saveReminder}
          onDelete={deleteReminder}
        />
      )}

      {showRoomSettings && (
        <RoomSettingsModal
          room={room}
          members={state.members}
          currentMemberId={state.currentMemberId}
          pendingCount={pendingCount}
          onClose={() => setShowRoomSettings(false)}
          onSelectCurrentMember={setCurrentMemberId}
          onUpdateRoom={updateRoomInfo}
          onAddMember={addMember}
          onUpdateMember={updateMember}
          onLeaveRoom={leaveRoom}
          onNotify={showToast}
        />
      )}

      {toast && <ToastBanner toast={toast} />}
    </div>
  );
}

function ToastBanner({ toast }: { toast: ToastMessage }) {
  return (
    <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 pl-4 pr-3 py-2 rounded-full bg-ink text-surface text-xs font-semibold shadow-lg flex items-center gap-3 whitespace-nowrap">
      <span>{toast.text}</span>
      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          onClick={toast.onAction}
          className="px-2.5 py-0.5 rounded-full bg-surface text-ink text-xs font-bold"
        >
          {toast.actionLabel}
        </button>
      )}
    </div>
  );
}
