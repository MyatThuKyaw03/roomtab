import { useState } from "react";
import { ArrowLeft, Home, KeyRound, Plus, UserCheck, Users, X } from "lucide-react";
import { SUPPORTED_CURRENCIES } from "../shared/money";
import type { CurrencyCode, RoomSnapshot } from "../shared/types";
import { ApiError } from "../lib/syncEngine";

interface OnboardingViewProps {
  initialJoinCode?: string;
  isOnline: boolean;
  onCreateRoom: (params: {
    name: string;
    currency: CurrencyCode;
    pin?: string;
    creatorName: string;
    otherMemberNames: string[];
  }) => Promise<void>;
  onLookupRoom: (params: { code: string; pin?: string }) => Promise<RoomSnapshot>;
  onCompleteJoin: (params: {
    snapshot: RoomSnapshot;
    pin?: string;
    memberId?: string;
    newMemberName?: string;
  }) => Promise<void>;
}

export function OnboardingView({
  initialJoinCode = "",
  isOnline,
  onCreateRoom,
  onLookupRoom,
  onCompleteJoin,
}: OnboardingViewProps) {
  const [mode, setMode] = useState<"create" | "join">(
    initialJoinCode ? "join" : "create",
  );

  // Create form — no prefilled fake roommates
  const [roomName, setRoomName] = useState("");
  const [creatorName, setCreatorName] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>("MMK");
  const [createPin, setCreatePin] = useState("");
  const [memberInput, setMemberInput] = useState("");
  const [otherMembers, setOtherMembers] = useState<string[]>([]);

  // Join form — 2-step: Room Code + PIN -> Select your name
  const [joinCode, setJoinCode] = useState(initialJoinCode.toUpperCase());
  const [joinPin, setJoinPin] = useState("");
  const [needsPinPrompt, setNeedsPinPrompt] = useState(false);
  const [foundRoom, setFoundRoom] = useState<RoomSnapshot | null>(null);
  const [newJoinName, setNewJoinName] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addMemberChip = () => {
    const clean = memberInput.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (
      lower === creatorName.trim().toLowerCase() ||
      otherMembers.some((m) => m.toLowerCase() === lower)
    ) {
      setMemberInput("");
      return;
    }
    setOtherMembers((prev) => [...prev, clean]);
    setMemberInput("");
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const pendingName = memberInput.trim();
    const finalOthers = pendingName
      ? Array.from(new Set([...otherMembers, pendingName]))
      : otherMembers;

    if (!roomName.trim()) {
      setError("Enter apartment name");
      return;
    }
    if (!creatorName.trim()) {
      setError("Enter your name");
      return;
    }

    setSubmitting(true);
    try {
      await onCreateRoom({
        name: roomName.trim(),
        currency,
        pin: createPin.trim() || undefined,
        creatorName: creatorName.trim(),
        otherMemberNames: finalOthers,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create room");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isOnline) {
      setError("Connect to internet to join a room");
      return;
    }
    if (joinCode.trim().length < 4) {
      setError("Enter the 6-letter room code");
      return;
    }

    setSubmitting(true);
    try {
      const snapshot = await onLookupRoom({
        code: joinCode,
        pin: joinPin || undefined,
      });
      setFoundRoom(snapshot);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "PIN_REQUIRED") {
          setNeedsPinPrompt(true);
          setError("Enter room PIN");
        } else if (err.code === "INVALID_PIN") {
          setNeedsPinPrompt(true);
          setError("Wrong PIN");
        } else if (err.code === "ROOM_NOT_FOUND") {
          setError("Room code not found");
        } else {
          setError("Could not join room");
        }
      } else {
        setError("Network error");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectExistingMember = async (memberId: string) => {
    if (!foundRoom) return;
    setError(null);
    setSubmitting(true);
    try {
      await onCompleteJoin({
        snapshot: foundRoom,
        pin: joinPin || undefined,
        memberId,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in");
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinAsNewMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!foundRoom || !newJoinName.trim()) return;
    setError(null);
    setSubmitting(true);
    try {
      await onCompleteJoin({
        snapshot: foundRoom,
        pin: joinPin || undefined,
        newMemberName: newJoinName.trim(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col justify-center px-5 py-8 max-w-md mx-auto safe-top safe-bottom">
      <div className="flex items-center gap-3 mb-7">
        <div className="w-11 h-11 rounded-2xl bg-brand text-brand-on flex items-center justify-center">
          <Home className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">RoomTab</h1>
          <p className="text-sm text-muted">Shared apartment expenses</p>
        </div>
      </div>

      {!foundRoom && (
        <div className="grid grid-cols-2 p-1 rounded-2xl bg-subtle mb-5">
          <button
            type="button"
            onClick={() => {
              setMode("create");
              setError(null);
            }}
            className={`py-2.5 text-sm font-semibold rounded-xl transition ${
              mode === "create"
                ? "bg-card text-ink shadow-xs"
                : "text-muted hover:text-ink"
            }`}
          >
            New Room
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("join");
              setError(null);
            }}
            className={`py-2.5 text-sm font-semibold rounded-xl transition ${
              mode === "join"
                ? "bg-card text-ink shadow-xs"
                : "text-muted hover:text-ink"
            }`}
          >
            Join Room
          </button>
        </div>
      )}

      {mode === "create" ? (
        <form
          onSubmit={handleCreate}
          className="bg-card border border-border rounded-3xl p-5 space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5">
              Apartment Name
            </label>
            <input
              type="text"
              placeholder="e.g. Room 4B"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              maxLength={80}
              className="w-full px-3.5 py-2.5 rounded-xl bg-subtle text-ink placeholder:text-muted/60 outline-none focus:ring-2 focus:ring-brand/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5">
              Your Name
            </label>
            <input
              type="text"
              placeholder="e.g. Myat"
              value={creatorName}
              onChange={(e) => setCreatorName(e.target.value)}
              maxLength={40}
              className="w-full px-3.5 py-2.5 rounded-xl bg-subtle text-ink placeholder:text-muted/60 outline-none focus:ring-2 focus:ring-brand/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5">
              Other Roommates
            </label>
            {otherMembers.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {otherMembers.map((name) => (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-subtle text-ink text-sm font-medium"
                  >
                    {name}
                    <button
                      type="button"
                      onClick={() =>
                        setOtherMembers((prev) => prev.filter((m) => m !== name))
                      }
                      aria-label={`Remove ${name}`}
                      className="text-muted hover:text-ink"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Add roommate name"
                value={memberInput}
                onChange={(e) => setMemberInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addMemberChip();
                  }
                }}
                maxLength={40}
                className="flex-1 px-3.5 py-2 rounded-xl bg-subtle text-ink placeholder:text-muted/60 text-sm outline-none focus:ring-2 focus:ring-brand/30"
              />
              <button
                type="button"
                onClick={addMemberChip}
                className="px-3.5 py-2 rounded-xl bg-subtle text-ink font-semibold text-sm inline-flex items-center gap-1 hover:opacity-80"
              >
                <Plus className="w-4 h-4" />
                Add
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5">
                Currency
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="w-full px-3 py-2.5 rounded-xl bg-subtle text-ink text-sm font-semibold outline-none"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5">
                PIN (Optional)
              </label>
              <input
                type="password"
                inputMode="numeric"
                placeholder="4 digits"
                value={createPin}
                onChange={(e) => setCreatePin(e.target.value.slice(0, 8))}
                className="w-full px-3 py-2.5 rounded-xl bg-subtle text-ink placeholder:text-muted/60 text-sm outline-none focus:ring-2 focus:ring-brand/30"
              />
            </div>
          </div>

          {error && <p className="text-sm text-danger font-medium">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-2xl bg-brand text-brand-on font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60 active:scale-[0.99] transition"
          >
            <Users className="w-4 h-4" />
            {submitting ? "Creating…" : "Create Room"}
          </button>
        </form>
      ) : foundRoom ? (
        <div className="bg-card border border-border rounded-3xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setFoundRoom(null);
                setError(null);
              }}
              aria-label="Back"
              className="w-8 h-8 rounded-full bg-subtle flex items-center justify-center text-ink"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-base font-bold truncate">
                {foundRoom.room.name}
              </div>
              <div className="text-xs text-muted">Select your name</div>
            </div>
          </div>

          <div className="space-y-2">
            {foundRoom.members
              .filter((m) => m.active)
              .map((member) => (
                <button
                  key={member.id}
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSelectExistingMember(member.id)}
                  className="w-full px-4 py-3 rounded-2xl bg-subtle hover:bg-brand hover:text-brand-on text-ink text-sm font-semibold flex items-center justify-between transition disabled:opacity-50"
                >
                  <span>{member.name}</span>
                  <UserCheck className="w-4 h-4 opacity-70" />
                </button>
              ))}
          </div>

          <form
            onSubmit={handleJoinAsNewMember}
            className="pt-2 border-t border-border flex gap-2"
          >
            <input
              type="text"
              placeholder="Not listed? Add your name"
              value={newJoinName}
              onChange={(e) => setNewJoinName(e.target.value)}
              maxLength={40}
              className="flex-1 px-3.5 py-2 rounded-xl bg-subtle text-ink placeholder:text-muted/60 text-sm outline-none focus:ring-2 focus:ring-brand/30"
            />
            <button
              type="submit"
              disabled={submitting || !newJoinName.trim()}
              className="px-3.5 py-2 rounded-xl bg-brand text-brand-on text-xs font-semibold disabled:opacity-40"
            >
              Join
            </button>
          </form>

          {error && <p className="text-sm text-danger font-medium">{error}</p>}
        </div>
      ) : (
        <form
          onSubmit={handleLookup}
          className="bg-card border border-border rounded-3xl p-5 space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5">
              Room Code
            </label>
            <input
              type="text"
              placeholder="e.g. A7K9P2"
              value={joinCode}
              onChange={(e) =>
                setJoinCode(
                  e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8),
                )
              }
              autoCapitalize="characters"
              className="w-full px-4 py-3 rounded-xl bg-subtle text-ink text-center text-lg font-bold tracking-[0.25em] placeholder:tracking-normal placeholder:font-normal placeholder:text-muted/60 outline-none focus:ring-2 focus:ring-brand/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-1.5">
              {needsPinPrompt ? "Room PIN" : "PIN (If set)"}
            </label>
            <input
              type="password"
              inputMode="numeric"
              placeholder="Optional"
              value={joinPin}
              onChange={(e) => setJoinPin(e.target.value.slice(0, 8))}
              className="w-full px-3.5 py-2.5 rounded-xl bg-subtle text-ink placeholder:text-muted/60 text-sm outline-none focus:ring-2 focus:ring-brand/30"
            />
          </div>

          {error && <p className="text-sm text-danger font-medium">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-2xl bg-brand text-brand-on font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60 active:scale-[0.99] transition"
          >
            <KeyRound className="w-4 h-4" />
            {submitting ? "Finding…" : "Continue"}
          </button>
        </form>
      )}
    </div>
  );
}
