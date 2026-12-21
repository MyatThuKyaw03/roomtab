import { useMemo, useState } from "react";
import {
  CalendarDays,
  CloudOff,
  History,
  RefreshCw,
  Settings,
  Wallet,
} from "lucide-react";
import { ExpenseModal } from "./components/ExpenseModal";
import { HistoryTab } from "./components/HistoryTab";
import { OnboardingView } from "./components/OnboardingView";
import { PaydayTab } from "./components/PaydayTab";
import { RoomSettingsModal } from "./components/RoomSettingsModal";
import { SettleModal } from "./components/SettleModal";
import { SplitTab } from "./components/SplitTab";
import { useRoomTab } from "./lib/useRoomTab";
import {
  formatIsoDateShort,
  getNextPayday,
  todayInYangon,
} from "./shared/payday";
import {
  calculateMonthSpend,
  calculateRoomBalances,
  formatChatSummary,
  simplifyDebts,
  type TransferInstruction,
} from "./shared/settlement";
import type { Expense } from "./shared/types";

type AppTab = "split" | "history" | "payday";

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
    updatePaydaySettings,
  } = useRoomTab();

  const [activeTab, setActiveTab] = useState<AppTab>("split");
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [showSettleModal, setShowSettleModal] = useState(false);
  const [suggestedTransfer, setSuggestedTransfer] =
    useState<TransferInstruction | null>(null);
  const [showRoomSettings, setShowRoomSettings] = useState(false);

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
        {toast && <ToastBanner text={toast.text} />}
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
            {pendingCount > 0
              ? `${pendingCount}`
              : !isOnline
                ? "Offline"
                : ""}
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

      {/* Bottom Tab Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur-md border-t border-border safe-bottom">
        <div className="max-w-md mx-auto grid grid-cols-3 h-16">
          {(
            [
              ["split", "Split", Wallet],
              ["history", "History", History],
              ["payday", "Payday", CalendarDays],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center justify-center gap-1 transition ${
                  active ? "text-brand" : "text-muted hover:text-ink"
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 2} />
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

      {toast && <ToastBanner text={toast.text} />}
    </div>
  );
}

function ToastBanner({ text }: { text: string }) {
  return (
    <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-ink text-surface text-xs font-semibold shadow-lg whitespace-nowrap">
      {text}
    </div>
  );
}
