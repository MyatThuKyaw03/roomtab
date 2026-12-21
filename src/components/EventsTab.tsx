import { useEffect, useMemo, useState } from "react";
import {
  Bell,
  BellOff,
  CalendarClock,
  Check,
  Plus,
  RotateCcw,
} from "lucide-react";
import {
  disableRoomPush,
  enableRoomPush,
  getActivePushSubscription,
} from "../lib/pushClient";
import { formatMoney } from "../shared/money";
import {
  formatIsoDateShort,
  formatIsoMonthShort,
  todayInYangon,
} from "../shared/payday";
import {
  computeReminderOccurrence,
  repeatLabel,
  sortOccurrences,
} from "../shared/reminders";
import type { CurrencyCode, Member, Reminder } from "../shared/types";

interface EventsTabProps {
  roomCode: string;
  roomPin: string | null;
  currency: CurrencyCode;
  currentMemberId: string | null;
  members: Member[];
  reminders: Reminder[];
  isOnline: boolean;
  onAddReminder: () => void;
  onEditReminder: (reminder: Reminder) => void;
  onMarkDone: (reminder: Reminder) => void;
  onReopen: (reminder: Reminder) => void;
  onNotify: (text: string) => void;
}

type EventsFilter = "upcoming" | "all" | "done";

export function EventsTab({
  roomCode,
  roomPin,
  currency,
  currentMemberId,
  members,
  reminders,
  isOnline,
  onAddReminder,
  onEditReminder,
  onMarkDone,
  onReopen,
  onNotify,
}: EventsTabProps) {
  const [filter, setFilter] = useState<EventsFilter>("upcoming");
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  const today = todayInYangon();

  useEffect(() => {
    let active = true;
    void getActivePushSubscription().then((sub) => {
      if (active) setPushSubscribed(Boolean(sub));
    });
    return () => {
      active = false;
    };
  }, [roomCode]);

  const memberLabel = (id: string | null | undefined) => {
    if (!id) return "";
    if (currentMemberId && id === currentMemberId) return "Me";
    return members.find((m) => m.id === id)?.name ?? "";
  };

  const activeReminders = useMemo(
    () => reminders.filter((r) => r.deletedAt == null),
    [reminders],
  );

  const occurrences = useMemo(
    () =>
      sortOccurrences(
        activeReminders.map((r) => computeReminderOccurrence(r, today)),
      ),
    [activeReminders, today],
  );

  const filtered = useMemo(() => {
    if (filter === "upcoming") {
      return occurrences.filter((o) => o.status !== "done");
    }
    if (filter === "done") {
      return occurrences.filter(
        (o) => o.status === "done" || Boolean(o.reminder.lastCompletedCycle),
      );
    }
    return occurrences;
  }, [occurrences, filter]);

  const overdueCount = useMemo(
    () => occurrences.filter((o) => o.status === "overdue").length,
    [occurrences],
  );

  const handleTogglePush = async () => {
    if (pushBusy) return;
    if (!isOnline) {
      onNotify("Connect to internet to update alerts");
      return;
    }
    setPushBusy(true);
    try {
      if (pushSubscribed) {
        await disableRoomPush({ roomCode, pin: roomPin });
        setPushSubscribed(false);
        onNotify("Event alerts off");
      } else {
        const result = await enableRoomPush({
          roomCode,
          pin: roomPin,
          memberId: currentMemberId,
        });
        if (result.ok) {
          setPushSubscribed(true);
          onNotify("Alerts on (event days only)");
        } else {
          onNotify(result.reason ?? "Could not enable alerts");
        }
      }
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <div className="space-y-3.5 pb-24">
      {/* Top filter + Alerts toggle */}
      <div className="flex items-center gap-2">
        <div className="flex-1 grid grid-cols-3 p-1 rounded-2xl bg-subtle">
          {(
            [
              ["upcoming", "Upcoming"],
              ["all", "All"],
              ["done", "Done"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setFilter(val)}
              className={`py-2 text-xs font-semibold rounded-xl transition ${
                filter === val
                  ? "bg-card text-ink shadow-xs"
                  : "text-muted hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void handleTogglePush()}
          disabled={pushBusy}
          aria-label={pushSubscribed ? "Turn off event alerts" : "Turn on event alerts"}
          className={`h-10 px-3 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition disabled:opacity-50 ${
            pushSubscribed
              ? "bg-brand text-brand-on"
              : "bg-subtle text-muted hover:text-ink"
          }`}
        >
          {pushSubscribed ? (
            <Bell className="w-3.5 h-3.5" />
          ) : (
            <BellOff className="w-3.5 h-3.5" />
          )}
          <span>{pushSubscribed ? "On" : "Alerts"}</span>
        </button>
      </div>

      {/* Overdue count strip (only when overdue exists) */}
      {overdueCount > 0 && filter !== "done" && (
        <div className="px-3.5 py-2 rounded-2xl bg-danger-soft text-danger text-xs font-semibold flex items-center justify-between">
          <span>
            {overdueCount === 1
              ? "1 overdue event"
              : `${overdueCount} overdue events`}
          </span>
          <span>Tap Done when paid</span>
        </div>
      )}

      {/* Event list */}
      {filtered.length === 0 ? (
        <button
          type="button"
          onClick={onAddReminder}
          className="w-full bg-card border border-border rounded-3xl py-10 px-4 text-muted text-sm font-medium flex flex-col items-center gap-2 hover:text-ink transition"
        >
          <CalendarClock className="w-5 h-5 opacity-70" />
          <span>
            {filter === "done" ? "No completed events" : "Add first event"}
          </span>
        </button>
      ) : (
        <div className="space-y-2">
          {filtered.map((occ) => {
            const r = occ.reminder;
            const dayNum = Number(occ.dueDate.slice(8, 10));
            const isOverdue = occ.status === "overdue";
            const isToday = occ.status === "today";
            const isDone = occ.status === "done";
            const completedBy = memberLabel(r.lastCompletedBy);

            const timingLabel = isDone
              ? completedBy
                ? `Done by ${completedBy}`
                : "Done"
              : isOverdue
                ? `Overdue ${Math.abs(occ.daysUntil)}d`
                : isToday
                  ? "Today"
                  : occ.daysUntil === 1
                    ? "Tomorrow"
                    : `In ${occ.daysUntil}d`;

            return (
              <div
                key={r.id}
                className={`rounded-2xl px-3 py-2.5 flex items-center gap-3 border transition ${
                  isOverdue
                    ? "bg-danger-soft/50 border-danger/30"
                    : isToday
                      ? "bg-accent-soft/60 border-accent/35"
                      : "bg-card border-border"
                }`}
              >
                {/* Date Badge (click row to edit) */}
                <button
                  type="button"
                  onClick={() => onEditReminder(r)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  <div
                    className={`w-11 h-11 rounded-xl flex flex-col items-center justify-center shrink-0 ${
                      isOverdue
                        ? "bg-danger-soft text-danger"
                        : isToday
                          ? "bg-accent-soft text-accent"
                          : "bg-subtle text-ink"
                    }`}
                  >
                    <span className="text-[10px] font-bold leading-none">
                      {formatIsoMonthShort(occ.dueDate)}
                    </span>
                    <span className="text-base font-bold leading-tight">
                      {dayNum}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-sm font-semibold truncate ${
                          isDone ? "line-through text-muted" : ""
                        }`}
                      >
                        {r.title}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md bg-subtle text-muted text-[10px] font-semibold shrink-0">
                        {repeatLabel(r.repeat)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs mt-0.5">
                      <span
                        className={`font-semibold ${
                          isOverdue
                            ? "text-danger"
                            : isToday
                              ? "text-accent"
                              : "text-muted"
                        }`}
                      >
                        {timingLabel}
                      </span>
                      <span className="text-muted">•</span>
                      <span className="text-muted">
                        {formatIsoDateShort(occ.dueDate)}
                      </span>
                      {r.amount && r.amount > 0 ? (
                        <>
                          <span className="text-muted">•</span>
                          <span className="text-ink font-semibold tabular-nums">
                            {formatMoney(r.amount, currency)}
                          </span>
                        </>
                      ) : null}
                    </div>
                  </div>
                </button>

                {/* One-click Done / Reopen action */}
                {isDone ? (
                  <button
                    type="button"
                    onClick={() => onReopen(r)}
                    aria-label={`Reopen ${r.title}`}
                    className="px-3 py-1.5 rounded-xl bg-subtle text-muted hover:text-ink text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Undo
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onMarkDone(r)}
                    aria-label={`Mark ${r.title} done`}
                    className="px-3 py-1.5 rounded-xl bg-brand text-brand-on text-xs font-semibold inline-flex items-center gap-1 shrink-0 active:scale-95 transition"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Done
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Floating Add Event Button */}
      <button
        type="button"
        onClick={onAddReminder}
        className="fixed right-5 bottom-24 z-30 h-13 px-5 rounded-full bg-brand text-brand-on font-semibold text-sm shadow-lg inline-flex items-center gap-2 active:scale-95 transition"
      >
        <Plus className="w-5 h-5" />
        Add
      </button>
    </div>
  );
}
