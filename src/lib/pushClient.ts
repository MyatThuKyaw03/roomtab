import type { PushConfigResponse } from "../shared/types";

function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  );
}

export function isIosBrowserNotStandalone(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const ua = navigator.userAgent || "";
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return isIos && !standalone;
}

function pinHeaders(pin: string | null): HeadersInit {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (pin && pin.trim()) {
    headers["X-Room-Pin"] = pin.trim();
  }
  return headers;
}

export async function fetchPushConfig(): Promise<PushConfigResponse> {
  try {
    const res = await fetch("/api/push/config");
    if (!res.ok) return { enabled: false, publicKey: null };
    return (await res.json()) as PushConfigResponse;
  } catch {
    return { enabled: false, publicKey: null };
  }
}

export async function getActivePushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function enableRoomPush(params: {
  roomCode: string;
  pin: string | null;
  memberId: string | null;
}): Promise<{ ok: boolean; reason?: string }> {
  if (!isPushSupported()) {
    if (isIosBrowserNotStandalone()) {
      return { ok: false, reason: "Add RoomTab to Home Screen on iPhone first" };
    }
    return { ok: false, reason: "Notifications not supported on this browser" };
  }

  const config = await fetchPushConfig();
  if (!config.enabled || !config.publicKey) {
    return { ok: false, reason: "Push server not configured yet" };
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return { ok: false, reason: "Notification permission blocked" };
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(config.publicKey),
    });
  }

  const subJson = sub.toJSON();
  const res = await fetch(
    `/api/rooms/${encodeURIComponent(params.roomCode)}/push/subscribe`,
    {
      method: "POST",
      headers: pinHeaders(params.pin),
      body: JSON.stringify({
        endpoint: sub.endpoint,
        keys: subJson.keys,
        memberId: params.memberId,
      }),
    },
  );

  if (!res.ok) {
    return { ok: false, reason: "Could not save notification settings" };
  }
  return { ok: true };
}

export async function disableRoomPush(params: {
  roomCode: string;
  pin: string | null;
}): Promise<boolean> {
  const sub = await getActivePushSubscription();
  if (!sub) return true;

  try {
    await fetch(
      `/api/rooms/${encodeURIComponent(params.roomCode)}/push/unsubscribe`,
      {
        method: "POST",
        headers: pinHeaders(params.pin),
        body: JSON.stringify({ endpoint: sub.endpoint }),
      },
    );
  } catch {
    // Still unsubscribe locally
  }

  try {
    await sub.unsubscribe();
  } catch {
    // Ignore
  }
  return true;
}
