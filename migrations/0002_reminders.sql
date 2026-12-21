-- RoomTab Shared Reminders & Free Web Push Subscriptions

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  title TEXT NOT NULL,
  repeat_type TEXT NOT NULL DEFAULT 'monthly',
  due_date TEXT NOT NULL,
  amount INTEGER,
  last_completed_cycle TEXT,
  last_completed_by TEXT,
  last_completed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_reminders_room_id ON reminders(room_id);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  member_id TEXT,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_push_subs_room_id ON push_subscriptions(room_id);
