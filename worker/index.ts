import {
  buildPushPayload,
  type PushSubscription as WebPushSubscription,
  type VapidKeys,
} from "@block65/webcrypto-web-push";
import { BUNDLED_MYANMAR_HOLIDAYS } from "../src/shared/bundledHolidays";
import {
  MYANMAR_HOLIDAYS_ICS_URL,
  parseMyanmarHolidaysIcs,
} from "../src/shared/ics";
import { todayInYangon } from "../src/shared/payday";
import {
  buildDueTodayPushMessage,
  isDueTodayForPush,
} from "../src/shared/reminders";
import type {
  CurrencyCode,
  Expense,
  ExpenseCategory,
  ExpenseSplit,
  HolidayApiResponse,
  Member,
  PushConfigResponse,
  Reminder,
  ReminderRepeat,
  Room,
  RoomSnapshot,
  Settlement,
  SplitType,
  SyncOperation,
  SyncRequest,
  SyncResponse,
} from "../src/shared/types";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const HOLIDAY_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const HOLIDAY_CACHE_ROW_ID = "mm_google_ics";
const MAX_BODY_BYTES = 512_000;
const VALID_CURRENCIES = new Set<CurrencyCode>(["MMK", "THB", "SGD", "USD"]);
const VALID_REPEATS = new Set<ReminderRepeat>(["monthly", "once", "yearly"]);

interface RoomRow {
  id: string;
  code: string;
  name: string;
  currency: string;
  pin_hash: string | null;
  created_at: number;
  updated_at: number;
}

interface MemberRow {
  id: string;
  room_id: string;
  name: string;
  active: number;
  created_at: number;
  updated_at: number;
}

interface ExpenseRow {
  id: string;
  room_id: string;
  title: string;
  amount: number;
  payer_id: string;
  date: string;
  category: string;
  split_type: string;
  splits_json: string;
  note: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

interface SettlementRow {
  id: string;
  room_id: string;
  from_member_id: string;
  to_member_id: string;
  amount: number;
  date: string;
  note: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

interface ReminderRow {
  id: string;
  room_id: string;
  title: string;
  repeat_type: string;
  due_date: string;
  amount: number | null;
  last_completed_cycle: string | null;
  last_completed_by: string | null;
  last_completed_at: number | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

interface PushSubRow {
  endpoint: string;
  room_id: string;
  member_id: string | null;
  p256dh: string;
  auth: string;
  created_at: number;
  updated_at: number;
}

interface HolidayCacheRow {
  id: string;
  holidays_json: string;
  synced_at: number;
}

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: HeadersInit,
): Response {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  if (!headers.has("Cache-Control")) {
    headers.set("Cache-Control", "no-store");
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function generateRoomCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let code = "";
  for (let i = 0; i < bytes.length; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

function sanitizeCurrency(raw: string | undefined): CurrencyCode {
  if (raw && VALID_CURRENCIES.has(raw as CurrencyCode)) {
    return raw as CurrencyCode;
  }
  return "MMK";
}

function sanitizeRepeat(raw: string | undefined): ReminderRepeat {
  if (raw && VALID_REPEATS.has(raw as ReminderRepeat)) {
    return raw as ReminderRepeat;
  }
  return "monthly";
}

async function hashPin(roomCode: string, pin: string): Promise<string> {
  const data = new TextEncoder().encode(
    `roomtab:${normalizeCode(roomCode)}:${pin.trim()}`,
  );
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array {
  const len = Math.floor(hex.length / 2);
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function verifyPin(
  roomCode: string,
  pin: string | null,
  expectedHash: string | null,
): Promise<{ ok: boolean; error?: string }> {
  if (!expectedHash) return { ok: true };
  if (!pin || !pin.trim()) return { ok: false, error: "PIN_REQUIRED" };
  const candidateHash = await hashPin(roomCode, pin);
  const a = hexToBytes(candidateHash);
  const b = hexToBytes(expectedHash);
  if (a.byteLength !== b.byteLength) return { ok: false, error: "INVALID_PIN" };
  const equal = crypto.subtle.timingSafeEqual(a, b);
  return equal ? { ok: true } : { ok: false, error: "INVALID_PIN" };
}

async function readJsonBody<T>(request: Request): Promise<T> {
  const contentLength = Number(request.headers.get("Content-Length") ?? "0");
  if (contentLength > MAX_BODY_BYTES) {
    throw new Error("PAYLOAD_TOO_LARGE");
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    throw new Error("PAYLOAD_TOO_LARGE");
  }
  return JSON.parse(text) as T;
}

function mapRoomRow(row: RoomRow): Room {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    currency: sanitizeCurrency(row.currency),
    hasPin: Boolean(row.pin_hash),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMemberRow(row: MemberRow): Member {
  return {
    id: row.id,
    roomId: row.room_id,
    name: row.name,
    active: row.active !== 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapExpenseRow(row: ExpenseRow): Expense {
  let splits: ExpenseSplit[] = [];
  try {
    const parsed = JSON.parse(row.splits_json);
    if (Array.isArray(parsed)) splits = parsed as ExpenseSplit[];
  } catch {
    splits = [];
  }
  return {
    id: row.id,
    roomId: row.room_id,
    title: row.title,
    amount: row.amount,
    payerId: row.payer_id,
    date: row.date,
    category: (row.category as ExpenseCategory) || "other",
    splitType: (row.split_type as SplitType) || "equal",
    splits,
    note: row.note ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapSettlementRow(row: SettlementRow): Settlement {
  return {
    id: row.id,
    roomId: row.room_id,
    fromMemberId: row.from_member_id,
    toMemberId: row.to_member_id,
    amount: row.amount,
    date: row.date,
    note: row.note ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapReminderRow(row: ReminderRow): Reminder {
  return {
    id: row.id,
    roomId: row.room_id,
    title: row.title,
    repeat: sanitizeRepeat(row.repeat_type),
    dueDate: row.due_date,
    amount: row.amount,
    lastCompletedCycle: row.last_completed_cycle,
    lastCompletedBy: row.last_completed_by,
    lastCompletedAt: row.last_completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

async function fetchRoomByCode(db: D1Database, code: string): Promise<RoomRow | null> {
  return db
    .prepare("SELECT * FROM rooms WHERE code = ?1")
    .bind(normalizeCode(code))
    .first<RoomRow>();
}

async function buildSnapshot(db: D1Database, roomRow: RoomRow): Promise<RoomSnapshot> {
  const [membersRes, expensesRes, settlementsRes, remindersRes] = await db.batch([
    db
      .prepare("SELECT * FROM members WHERE room_id = ?1 ORDER BY created_at ASC")
      .bind(roomRow.id),
    db
      .prepare("SELECT * FROM expenses WHERE room_id = ?1 ORDER BY date DESC, created_at DESC")
      .bind(roomRow.id),
    db
      .prepare("SELECT * FROM settlements WHERE room_id = ?1 ORDER BY date DESC, created_at DESC")
      .bind(roomRow.id),
    db
      .prepare("SELECT * FROM reminders WHERE room_id = ?1 ORDER BY created_at ASC")
      .bind(roomRow.id),
  ]);

  return {
    room: mapRoomRow(roomRow),
    members: ((membersRes.results ?? []) as MemberRow[]).map(mapMemberRow),
    expenses: ((expensesRes.results ?? []) as ExpenseRow[]).map(mapExpenseRow),
    settlements: ((settlementsRes.results ?? []) as SettlementRow[]).map(mapSettlementRow),
    reminders: ((remindersRes.results ?? []) as ReminderRow[]).map(mapReminderRow),
    serverTime: Date.now(),
  };
}

async function applyOperation(
  db: D1Database,
  roomId: string,
  op: SyncOperation,
): Promise<void> {
  switch (op.type) {
    case "UPDATE_ROOM": {
      const name = op.payload.name.trim().slice(0, 80);
      if (!name) return;
      const currency = sanitizeCurrency(op.payload.currency);
      await db
        .prepare(
          `UPDATE rooms
           SET name = ?1, currency = ?2, updated_at = ?3
           WHERE id = ?4 AND updated_at <= ?3`,
        )
        .bind(name, currency, op.payload.updatedAt, roomId)
        .run();
      return;
    }

    case "UPSERT_MEMBER": {
      const m = op.payload;
      const name = m.name.trim().slice(0, 60);
      if (!m.id || !name) return;
      await db
        .prepare(
          `INSERT INTO members (id, room_id, name, active, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             active = excluded.active,
             updated_at = excluded.updated_at
           WHERE members.room_id = excluded.room_id AND members.updated_at <= excluded.updated_at`,
        )
        .bind(m.id, roomId, name, m.active ? 1 : 0, m.createdAt, m.updatedAt)
        .run();
      return;
    }

    case "UPSERT_EXPENSE": {
      const e = op.payload;
      const title = e.title.trim().slice(0, 120);
      if (!e.id || !title || !Number.isInteger(e.amount) || e.amount <= 0) return;
      await db
        .prepare(
          `INSERT INTO expenses (
             id, room_id, title, amount, payer_id, date, category, split_type,
             splits_json, note, created_at, updated_at, deleted_at
           )
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
           ON CONFLICT(id) DO UPDATE SET
             title = excluded.title,
             amount = excluded.amount,
             payer_id = excluded.payer_id,
             date = excluded.date,
             category = excluded.category,
             split_type = excluded.split_type,
             splits_json = excluded.splits_json,
             note = excluded.note,
             updated_at = excluded.updated_at,
             deleted_at = excluded.deleted_at
           WHERE expenses.room_id = excluded.room_id AND expenses.updated_at <= excluded.updated_at`,
        )
        .bind(
          e.id,
          roomId,
          title,
          e.amount,
          e.payerId,
          e.date,
          e.category || "other",
          e.splitType || "equal",
          JSON.stringify(e.splits ?? []),
          e.note?.trim().slice(0, 300) ?? null,
          e.createdAt,
          e.updatedAt,
          e.deletedAt ?? null,
        )
        .run();
      return;
    }

    case "DELETE_EXPENSE": {
      await db
        .prepare(
          `UPDATE expenses
           SET deleted_at = ?1, updated_at = ?2
           WHERE id = ?3 AND room_id = ?4 AND updated_at <= ?2`,
        )
        .bind(op.payload.deletedAt, op.payload.updatedAt, op.payload.id, roomId)
        .run();
      return;
    }

    case "UPSERT_SETTLEMENT": {
      const s = op.payload;
      if (!s.id || !Number.isInteger(s.amount) || s.amount <= 0) return;
      if (s.fromMemberId === s.toMemberId) return;
      await db
        .prepare(
          `INSERT INTO settlements (
             id, room_id, from_member_id, to_member_id, amount, date, note,
             created_at, updated_at, deleted_at
           )
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
           ON CONFLICT(id) DO UPDATE SET
             from_member_id = excluded.from_member_id,
             to_member_id = excluded.to_member_id,
             amount = excluded.amount,
             date = excluded.date,
             note = excluded.note,
             updated_at = excluded.updated_at,
             deleted_at = excluded.deleted_at
           WHERE settlements.room_id = excluded.room_id AND settlements.updated_at <= excluded.updated_at`,
        )
        .bind(
          s.id,
          roomId,
          s.fromMemberId,
          s.toMemberId,
          s.amount,
          s.date,
          s.note?.trim().slice(0, 300) ?? null,
          s.createdAt,
          s.updatedAt,
          s.deletedAt ?? null,
        )
        .run();
      return;
    }

    case "DELETE_SETTLEMENT": {
      await db
        .prepare(
          `UPDATE settlements
           SET deleted_at = ?1, updated_at = ?2
           WHERE id = ?3 AND room_id = ?4 AND updated_at <= ?2`,
        )
        .bind(op.payload.deletedAt, op.payload.updatedAt, op.payload.id, roomId)
        .run();
      return;
    }

    case "UPSERT_REMINDER": {
      const r = op.payload;
      const title = r.title.trim().slice(0, 120);
      if (!r.id || !title || !/^\d{4}-\d{2}-\d{2}$/.test(r.dueDate)) return;
      const amount =
        r.amount != null && Number.isInteger(r.amount) && r.amount > 0
          ? r.amount
          : null;
      await db
        .prepare(
          `INSERT INTO reminders (
             id, room_id, title, repeat_type, due_date, amount,
             last_completed_cycle, last_completed_by, last_completed_at,
             created_at, updated_at, deleted_at
           )
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
           ON CONFLICT(id) DO UPDATE SET
             title = excluded.title,
             repeat_type = excluded.repeat_type,
             due_date = excluded.due_date,
             amount = excluded.amount,
             last_completed_cycle = excluded.last_completed_cycle,
             last_completed_by = excluded.last_completed_by,
             last_completed_at = excluded.last_completed_at,
             updated_at = excluded.updated_at,
             deleted_at = excluded.deleted_at
           WHERE reminders.room_id = excluded.room_id AND reminders.updated_at <= excluded.updated_at`,
        )
        .bind(
          r.id,
          roomId,
          title,
          sanitizeRepeat(r.repeat),
          r.dueDate,
          amount,
          r.lastCompletedCycle ?? null,
          r.lastCompletedBy ?? null,
          r.lastCompletedAt ?? null,
          r.createdAt,
          r.updatedAt,
          r.deletedAt ?? null,
        )
        .run();
      return;
    }

    case "DELETE_REMINDER": {
      await db
        .prepare(
          `UPDATE reminders
           SET deleted_at = ?1, updated_at = ?2
           WHERE id = ?3 AND room_id = ?4 AND updated_at <= ?2`,
        )
        .bind(op.payload.deletedAt, op.payload.updatedAt, op.payload.id, roomId)
        .run();
      return;
    }
  }
}

function getVapidKeys(env: Env): VapidKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const subject = env.VAPID_SUBJECT?.trim() || "mailto:admin@roomtab.app";
  if (!publicKey || !privateKey) return null;
  return { subject, publicKey, privateKey };
}

async function sendWebPush(
  db: D1Database,
  sub: PushSubRow,
  vapid: VapidKeys,
  notification: { title: string; body: string; url?: string },
): Promise<boolean> {
  const pushSub: WebPushSubscription = {
    endpoint: sub.endpoint,
    expirationTime: null,
    keys: {
      p256dh: sub.p256dh,
      auth: sub.auth,
    },
  };

  try {
    const payload = await buildPushPayload(
      {
        data: JSON.stringify({
          title: notification.title,
          body: notification.body,
          url: notification.url ?? "/#events",
        }),
        options: {
          ttl: 43_200,
          urgency: "normal",
        },
      },
      pushSub,
      vapid,
    );

    const res = await fetch(pushSub.endpoint, payload);
    if (res.status === 404 || res.status === 410) {
      await db
        .prepare("DELETE FROM push_subscriptions WHERE endpoint = ?1")
        .bind(sub.endpoint)
        .run();
      return false;
    }
    return res.ok;
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "web_push_send_failed",
        endpointHost: (() => {
          try {
            return new URL(sub.endpoint).host;
          } catch {
            return "unknown";
          }
        })(),
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return false;
  }
}

async function handleCreateRoom(request: Request, env: Env): Promise<Response> {
  const body = await readJsonBody<{
    id?: string;
    code?: string;
    name?: string;
    currency?: CurrencyCode;
    pin?: string;
    members?: Array<{ id?: string; name: string }>;
  }>(request);

  const name = (body.name ?? "").trim().slice(0, 80);
  if (!name) {
    return jsonResponse({ error: "Room name is required" }, 400);
  }

  const rawMembers = (body.members ?? [])
    .map((m) => ({
      id: m.id?.trim() || crypto.randomUUID(),
      name: m.name.trim().slice(0, 60),
    }))
    .filter((m) => m.name.length > 0);

  if (rawMembers.length === 0) {
    return jsonResponse({ error: "At least one roommate is required" }, 400);
  }

  const now = Date.now();
  const roomId = body.id?.trim() || crypto.randomUUID();
  let code = body.code ? normalizeCode(body.code) : generateRoomCode();
  if (code.length < 4) code = generateRoomCode();

  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await fetchRoomByCode(env.DB, code);
    if (!existing) break;
    code = generateRoomCode();
  }

  const currency = sanitizeCurrency(body.currency);
  const pinHash = body.pin && body.pin.trim() ? await hashPin(code, body.pin) : null;

  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO rooms (id, code, name, currency, pin_hash, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    ).bind(roomId, code, name, currency, pinHash, now, now),
    ...rawMembers.map((m) =>
      env.DB.prepare(
        `INSERT INTO members (id, room_id, name, active, created_at, updated_at)
         VALUES (?1, ?2, ?3, 1, ?4, ?5)`,
      ).bind(m.id, roomId, m.name, now, now),
    ),
  ];

  await env.DB.batch(statements);

  const created = await fetchRoomByCode(env.DB, code);
  if (!created) {
    return jsonResponse({ error: "Failed to create room" }, 500);
  }

  console.log(
    JSON.stringify({
      event: "room_created",
      roomId: created.id,
      code: created.code,
      memberCount: rawMembers.length,
    }),
  );

  const snapshot = await buildSnapshot(env.DB, created);
  return jsonResponse(snapshot, 201);
}

async function handleGetRoom(
  code: string,
  request: Request,
  env: Env,
): Promise<Response> {
  const roomRow = await fetchRoomByCode(env.DB, code);
  if (!roomRow) {
    return jsonResponse({ error: "ROOM_NOT_FOUND" }, 404);
  }

  const pinCheck = await verifyPin(
    roomRow.code,
    request.headers.get("X-Room-Pin"),
    roomRow.pin_hash,
  );
  if (!pinCheck.ok) {
    return jsonResponse({ error: pinCheck.error }, 401);
  }

  const snapshot = await buildSnapshot(env.DB, roomRow);
  return jsonResponse(snapshot);
}

async function handleSyncRoom(
  code: string,
  request: Request,
  env: Env,
): Promise<Response> {
  const normalizedCode = normalizeCode(code);
  const body = await readJsonBody<SyncRequest>(request);
  const providedPin = request.headers.get("X-Room-Pin");

  let roomRow = await fetchRoomByCode(env.DB, normalizedCode);

  if (!roomRow && body.bootstrapRoom) {
    const boot = body.bootstrapRoom;
    const bootName = boot.room.name.trim().slice(0, 80) || "My Apartment";
    const bootCurrency = sanitizeCurrency(boot.room.currency);
    const pinRaw = boot.pin ?? providedPin ?? "";
    const pinHash = pinRaw.trim() ? await hashPin(normalizedCode, pinRaw) : null;

    const stmts: D1PreparedStatement[] = [
      env.DB.prepare(
        `INSERT OR IGNORE INTO rooms (id, code, name, currency, pin_hash, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
      ).bind(
        boot.room.id,
        normalizedCode,
        bootName,
        bootCurrency,
        pinHash,
        boot.room.createdAt,
        boot.room.updatedAt,
      ),
      ...boot.members.map((m) =>
        env.DB.prepare(
          `INSERT OR IGNORE INTO members (id, room_id, name, active, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
        ).bind(
          m.id,
          boot.room.id,
          m.name.trim().slice(0, 60),
          m.active ? 1 : 0,
          m.createdAt,
          m.updatedAt,
        ),
      ),
    ];
    await env.DB.batch(stmts);
    roomRow = await fetchRoomByCode(env.DB, normalizedCode);
  }

  if (!roomRow) {
    return jsonResponse({ error: "ROOM_NOT_FOUND" }, 404);
  }

  const pinCheck = await verifyPin(roomRow.code, providedPin, roomRow.pin_hash);
  if (!pinCheck.ok) {
    return jsonResponse({ error: pinCheck.error }, 401);
  }

  const operations = Array.isArray(body.operations) ? body.operations : [];
  const ackedOpIds: string[] = [];

  for (const op of operations) {
    await applyOperation(env.DB, roomRow.id, op);
    ackedOpIds.push(op.opId);
  }

  const freshRoomRow = (await fetchRoomByCode(env.DB, roomRow.code)) ?? roomRow;
  const snapshot = await buildSnapshot(env.DB, freshRoomRow);

  console.log(
    JSON.stringify({
      event: "room_synced",
      roomId: freshRoomRow.id,
      opsApplied: ackedOpIds.length,
    }),
  );

  const response: SyncResponse = {
    ackedOpIds,
    snapshot,
    serverTime: Date.now(),
  };
  return jsonResponse(response);
}

async function handlePushSubscribe(
  code: string,
  request: Request,
  env: Env,
): Promise<Response> {
  const roomRow = await fetchRoomByCode(env.DB, code);
  if (!roomRow) return jsonResponse({ error: "ROOM_NOT_FOUND" }, 404);

  const pinCheck = await verifyPin(
    roomRow.code,
    request.headers.get("X-Room-Pin"),
    roomRow.pin_hash,
  );
  if (!pinCheck.ok) return jsonResponse({ error: pinCheck.error }, 401);

  const body = await readJsonBody<{
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
    memberId?: string | null;
  }>(request);

  const endpoint = body.endpoint?.trim() ?? "";
  const p256dh = body.keys?.p256dh?.trim() ?? "";
  const auth = body.keys?.auth?.trim() ?? "";

  if (!endpoint.startsWith("https://") || !p256dh || !auth) {
    return jsonResponse({ error: "INVALID_SUBSCRIPTION" }, 400);
  }

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO push_subscriptions (endpoint, room_id, member_id, p256dh, auth, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT(endpoint) DO UPDATE SET
       room_id = excluded.room_id,
       member_id = excluded.member_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       updated_at = excluded.updated_at`,
  )
    .bind(endpoint, roomRow.id, body.memberId ?? null, p256dh, auth, now, now)
    .run();

  return jsonResponse({ ok: true });
}

async function handlePushUnsubscribe(
  code: string,
  request: Request,
  env: Env,
): Promise<Response> {
  const roomRow = await fetchRoomByCode(env.DB, code);
  if (!roomRow) return jsonResponse({ error: "ROOM_NOT_FOUND" }, 404);

  const pinCheck = await verifyPin(
    roomRow.code,
    request.headers.get("X-Room-Pin"),
    roomRow.pin_hash,
  );
  if (!pinCheck.ok) return jsonResponse({ error: pinCheck.error }, 401);

  const body = await readJsonBody<{ endpoint?: string }>(request);
  const endpoint = body.endpoint?.trim() ?? "";
  if (endpoint) {
    await env.DB.prepare(
      "DELETE FROM push_subscriptions WHERE endpoint = ?1 AND room_id = ?2",
    )
      .bind(endpoint, roomRow.id)
      .run();
  }
  return jsonResponse({ ok: true });
}

async function handlePushTest(
  code: string,
  request: Request,
  env: Env,
): Promise<Response> {
  const vapid = getVapidKeys(env);
  if (!vapid) return jsonResponse({ error: "PUSH_NOT_CONFIGURED" }, 503);

  const roomRow = await fetchRoomByCode(env.DB, code);
  if (!roomRow) return jsonResponse({ error: "ROOM_NOT_FOUND" }, 404);

  const pinCheck = await verifyPin(
    roomRow.code,
    request.headers.get("X-Room-Pin"),
    roomRow.pin_hash,
  );
  if (!pinCheck.ok) return jsonResponse({ error: pinCheck.error }, 401);

  const body = await readJsonBody<{ endpoint?: string }>(request);
  const endpoint = body.endpoint?.trim() ?? "";
  const sub = await env.DB.prepare(
    "SELECT * FROM push_subscriptions WHERE endpoint = ?1 AND room_id = ?2",
  )
    .bind(endpoint, roomRow.id)
    .first<PushSubRow>();

  if (!sub) return jsonResponse({ error: "SUBSCRIPTION_NOT_FOUND" }, 404);

  const sent = await sendWebPush(env.DB, sub, vapid, {
    title: roomRow.name,
    body: "Event alerts are active. You will only be notified on event days.",
    url: "/#events",
  });
  return jsonResponse({ ok: sent });
}

async function handleScheduledEventAlerts(env: Env): Promise<void> {
  const vapid = getVapidKeys(env);
  if (!vapid) {
    console.log(JSON.stringify({ event: "cron_skipped_no_vapid" }));
    return;
  }

  const today = todayInYangon();
  const subsRes = await env.DB.prepare(
    "SELECT * FROM push_subscriptions",
  ).all<PushSubRow>();
  const allSubs = subsRes.results ?? [];
  if (allSubs.length === 0) return;

  const subsByRoom = new Map<string, PushSubRow[]>();
  for (const sub of allSubs) {
    const list = subsByRoom.get(sub.room_id) ?? [];
    list.push(sub);
    subsByRoom.set(sub.room_id, list);
  }

  let roomsChecked = 0;
  let notificationsSent = 0;

  for (const [roomId, roomSubs] of subsByRoom.entries()) {
    roomsChecked += 1;
    const [roomRow, remindersRes] = await Promise.all([
      env.DB.prepare("SELECT * FROM rooms WHERE id = ?1")
        .bind(roomId)
        .first<RoomRow>(),
      env.DB.prepare(
        "SELECT * FROM reminders WHERE room_id = ?1 AND deleted_at IS NULL",
      )
        .bind(roomId)
        .all<ReminderRow>(),
    ]);
    if (!roomRow) continue;

    const reminders = (remindersRes.results ?? []).map(mapReminderRow);
    // Strictly notify ONLY for events due TODAY — never spam on empty days
    const dueToday = reminders.filter((r) => isDueTodayForPush(r, today));
    if (dueToday.length === 0) continue;

    const msg = buildDueTodayPushMessage(
      dueToday,
      roomRow.name,
      sanitizeCurrency(roomRow.currency),
    );
    if (!msg) continue;

    for (const sub of roomSubs) {
      const ok = await sendWebPush(env.DB, sub, vapid, {
        title: msg.title,
        body: msg.body,
        url: "/#events",
      });
      if (ok) notificationsSent += 1;
    }
  }

  console.log(
    JSON.stringify({
      event: "cron_event_alerts_complete",
      today,
      roomsChecked,
      notificationsSent,
    }),
  );
}

async function handleGetHolidays(url: URL, env: Env): Promise<Response> {
  const force = url.searchParams.get("force") === "1";
  const now = Date.now();

  let cachedRow: HolidayCacheRow | null = null;
  try {
    cachedRow = await env.DB.prepare("SELECT * FROM holiday_cache WHERE id = ?1")
      .bind(HOLIDAY_CACHE_ROW_ID)
      .first<HolidayCacheRow>();
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "holiday_cache_read_error",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }

  const cacheFresh =
    cachedRow && now - cachedRow.synced_at < HOLIDAY_CACHE_TTL_MS;

  if (!force && cacheFresh && cachedRow) {
    const payload: HolidayApiResponse = {
      holidays: JSON.parse(cachedRow.holidays_json) as Record<string, string>,
      syncedAt: cachedRow.synced_at,
      source: "cache",
    };
    return jsonResponse(payload, 200, {
      "Cache-Control": "public, max-age=3600",
    });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const res = await fetch(MYANMAR_HOLIDAYS_ICS_URL, {
      headers: {
        Accept: "text/calendar, text/plain, */*",
        "User-Agent": "RoomTabWorker/1.0",
      },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!res.ok) {
      throw new Error(`ICS upstream returned HTTP ${res.status}`);
    }

    const icsText = await res.text();
    const parsed = parseMyanmarHolidaysIcs(icsText);
    if (Object.keys(parsed).length === 0) {
      throw new Error("Parsed zero holidays from ICS feed");
    }

    await env.DB.prepare(
      `INSERT INTO holiday_cache (id, holidays_json, synced_at)
       VALUES (?1, ?2, ?3)
       ON CONFLICT(id) DO UPDATE SET
         holidays_json = excluded.holidays_json,
         synced_at = excluded.synced_at`,
    )
      .bind(HOLIDAY_CACHE_ROW_ID, JSON.stringify(parsed), now)
      .run();

    console.log(
      JSON.stringify({
        event: "holidays_synced",
        count: Object.keys(parsed).length,
      }),
    );

    const payload: HolidayApiResponse = {
      holidays: parsed,
      syncedAt: now,
      source: "google_ics",
    };
    return jsonResponse(payload, 200, {
      "Cache-Control": "public, max-age=3600",
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "holidays_sync_failed",
        error: err instanceof Error ? err.message : String(err),
      }),
    );

    if (cachedRow) {
      const payload: HolidayApiResponse = {
        holidays: JSON.parse(cachedRow.holidays_json) as Record<string, string>,
        syncedAt: cachedRow.synced_at,
        source: "cache",
      };
      return jsonResponse(payload);
    }

    const fallback: HolidayApiResponse = {
      holidays: BUNDLED_MYANMAR_HOLIDAYS,
      syncedAt: null,
      source: "bundled_fallback",
    };
    return jsonResponse(fallback);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    try {
      if (url.pathname === "/api/health" && request.method === "GET") {
        return jsonResponse({ ok: true, service: "roomtab", time: Date.now() });
      }

      if (url.pathname === "/api/push/config" && request.method === "GET") {
        const vapid = getVapidKeys(env);
        const cfg: PushConfigResponse = {
          enabled: Boolean(vapid),
          publicKey: vapid?.publicKey ?? null,
        };
        return jsonResponse(cfg);
      }

      if (url.pathname === "/api/holidays" && request.method === "GET") {
        return await handleGetHolidays(url, env);
      }

      if (url.pathname === "/api/rooms" && request.method === "POST") {
        return await handleCreateRoom(request, env);
      }

      const roomMatch = /^\/api\/rooms\/([^/]+)$/.exec(url.pathname);
      if (roomMatch && request.method === "GET") {
        return await handleGetRoom(decodeURIComponent(roomMatch[1]), request, env);
      }

      const syncMatch = /^\/api\/rooms\/([^/]+)\/sync$/.exec(url.pathname);
      if (syncMatch && request.method === "POST") {
        return await handleSyncRoom(decodeURIComponent(syncMatch[1]), request, env);
      }

      const subMatch = /^\/api\/rooms\/([^/]+)\/push\/subscribe$/.exec(url.pathname);
      if (subMatch && request.method === "POST") {
        return await handlePushSubscribe(decodeURIComponent(subMatch[1]), request, env);
      }

      const unsubMatch = /^\/api\/rooms\/([^/]+)\/push\/unsubscribe$/.exec(url.pathname);
      if (unsubMatch && request.method === "POST") {
        return await handlePushUnsubscribe(decodeURIComponent(unsubMatch[1]), request, env);
      }

      const testPushMatch = /^\/api\/rooms\/([^/]+)\/push\/test$/.exec(url.pathname);
      if (testPushMatch && request.method === "POST") {
        return await handlePushTest(decodeURIComponent(testPushMatch[1]), request, env);
      }

      return jsonResponse({ error: "NOT_FOUND" }, 404);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message === "PAYLOAD_TOO_LARGE") {
        return jsonResponse({ error: "PAYLOAD_TOO_LARGE" }, 413);
      }
      if (err instanceof SyntaxError) {
        return jsonResponse({ error: "INVALID_JSON" }, 400);
      }
      console.error(
        JSON.stringify({
          event: "unhandled_api_error",
          path: url.pathname,
          method: request.method,
          error: message,
        }),
      );
      return jsonResponse({ error: "INTERNAL_ERROR" }, 500);
    }
  },

  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(handleScheduledEventAlerts(env));
  },
} satisfies ExportedHandler<Env>;
