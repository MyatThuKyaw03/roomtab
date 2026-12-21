import { useState } from "react";
import { Check, Copy, Link2, LogOut, Plus, UserCheck, UserMinus, X } from "lucide-react";
import { SUPPORTED_CURRENCIES } from "../shared/money";
import type { CurrencyCode, Member, Room } from "../shared/types";

interface RoomSettingsModalProps {
  room: Room;
  members: Member[];
  currentMemberId: string | null;
  pendingCount: number;
  onClose: () => void;
  onSelectCurrentMember: (id: string) => void;
  onUpdateRoom: (params: { name: string; currency: CurrencyCode }) => void;
  onAddMember: (name: string) => void;
  onUpdateMember: (id: string, patch: { name?: string; active?: boolean }) => void;
  onLeaveRoom: () => void;
  onNotify: (text: string) => void;
}

export function RoomSettingsModal({
  room,
  members,
  currentMemberId,
  pendingCount,
  onClose,
  onSelectCurrentMember,
  onUpdateRoom,
  onAddMember,
  onUpdateMember,
  onLeaveRoom,
  onNotify,
}: RoomSettingsModalProps) {
  const [name, setName] = useState(room.name);
  const [currency, setCurrency] = useState<CurrencyCode>(room.currency);
  const [newMember, setNewMember] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);

  const copyText = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(message);
    } catch {
      onNotify(text);
    }
  };

  const handleSaveRoom = () => {
    if (!name.trim()) return;
    onUpdateRoom({ name: name.trim(), currency });
    onNotify("Room updated");
  };

  const handleAddMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMember.trim()) return;
    onAddMember(newMember.trim());
    setNewMember("");
  };

  const inviteUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/?join=${room.code}`
      : room.code;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-card rounded-t-3xl p-5 space-y-5 safe-bottom max-h-[88dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">Room Settings</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-subtle flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Invite Code */}
        <div className="rounded-2xl bg-subtle p-3.5 flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] font-semibold text-muted uppercase tracking-wider">
              Invite Code
            </div>
            <div className="text-xl font-extrabold tracking-[0.2em]">
              {room.code}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCopiedCode(true);
                void copyText(room.code, "Code copied");
                window.setTimeout(() => setCopiedCode(false), 1500);
              }}
              className="px-3 py-2 rounded-xl bg-card text-xs font-semibold inline-flex items-center gap-1"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-ink" /> : <Copy className="w-3.5 h-3.5" />}
              Code
            </button>
            <button
              type="button"
              onClick={() => void copyText(inviteUrl, "Invite link copied")}
              className="px-3 py-2 rounded-xl bg-brand text-brand-on text-xs font-semibold inline-flex items-center gap-1"
            >
              <Link2 className="w-3.5 h-3.5" />
              Link
            </button>
          </div>
        </div>

        {/* Signed in as */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-muted uppercase tracking-wider">
            Signed in as (shown as Me)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {members
              .filter((m) => m.active)
              .map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectCurrentMember(m.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                    currentMemberId === m.id
                      ? "bg-brand text-brand-on"
                      : "bg-subtle text-ink"
                  }`}
                >
                  {m.name}
                  {currentMemberId === m.id ? " (Me)" : ""}
                </button>
              ))}
          </div>
        </div>

        {/* Room Name & Currency */}
        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-muted uppercase tracking-wider">
            Apartment
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              className="flex-1 px-3 py-2 rounded-xl bg-subtle text-sm font-semibold outline-none focus:ring-2 focus:ring-brand/40"
            />
            <select
              value={currency}
              onChange={(e) => {
                const next = e.target.value as CurrencyCode;
                setCurrency(next);
                onUpdateRoom({ name: name.trim() || room.name, currency: next });
              }}
              className="px-3 py-2 rounded-xl bg-subtle text-sm font-semibold outline-none"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            {name.trim() !== room.name && (
              <button
                type="button"
                onClick={handleSaveRoom}
                className="px-3 py-2 rounded-xl bg-brand text-brand-on text-xs font-semibold"
              >
                Save
              </button>
            )}
          </div>
        </div>

        {/* Roommates */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-muted uppercase tracking-wider">
            Roommates
          </div>
          <div className="space-y-1.5">
            {members.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-subtle/70"
              >
                <span
                  className={`text-sm font-medium ${
                    m.active ? "" : "line-through text-muted"
                  }`}
                >
                  {m.name}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdateMember(m.id, { active: !m.active })}
                  aria-label={m.active ? `Archive ${m.name}` : `Restore ${m.name}`}
                  className="p-1.5 rounded-lg text-muted hover:text-ink"
                >
                  {m.active ? (
                    <UserMinus className="w-4 h-4" />
                  ) : (
                    <UserCheck className="w-4 h-4 text-positive" />
                  )}
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddMember} className="flex gap-2 pt-1">
            <input
              type="text"
              placeholder="Add roommate"
              value={newMember}
              onChange={(e) => setNewMember(e.target.value)}
              maxLength={40}
              className="flex-1 px-3 py-2 rounded-xl bg-subtle text-sm outline-none focus:ring-2 focus:ring-brand/40"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-xl bg-subtle text-ink text-xs font-semibold inline-flex items-center gap-1"
            >
              <Plus className="w-4 h-4" />
              Add
            </button>
          </form>
        </div>

        {/* Leave / Switch Room */}
        <button
          type="button"
          onClick={() => {
            if (
              pendingCount > 0 &&
              !window.confirm(
                `You have ${pendingCount} unsynced change(s). Leave this room anyway?`,
              )
            ) {
              return;
            }
            onLeaveRoom();
            onClose();
          }}
          className="w-full py-2.5 rounded-2xl bg-danger-soft text-danger text-sm font-semibold inline-flex items-center justify-center gap-2"
        >
          <LogOut className="w-4 h-4" />
          Switch Room
        </button>
      </div>
    </div>
  );
}
