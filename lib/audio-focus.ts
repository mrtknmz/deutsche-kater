type Channel = "translation" | "selection" | "lesson" | "vocabulary";
const eventName = "deutscher-kater:audio-start";
const wireName = "dk:audio-focus:v1";
type Claim = { at: number; id: string };
let latest: Claim | undefined;
let transport: BroadcastChannel | undefined;
let subscriptions = 0;

function receive(value: unknown) {
  if (
    !value ||
    typeof value !== "object" ||
    !("at" in value) ||
    !("id" in value)
  )
    return;
  const { at, id } = value;
  if (typeof at !== "number" || !Number.isFinite(at) || typeof id !== "string")
    return;
  if (latest && (at < latest.at || (at === latest.at && id <= latest.id)))
    return;
  latest = { at, id };
  // A different tab can be playing the same type of audio.
  window.dispatchEvent(new CustomEvent(eventName, { detail: null }));
}

function onStorage(event: StorageEvent) {
  if (event.key !== wireName || !event.newValue) return;
  try {
    receive(JSON.parse(event.newValue));
  } catch {
    /* Ignore unrelated or corrupt storage values. */
  }
}

export function takeAudioFocus(channel: Channel) {
  const claim = {
    at: Math.max(
      performance.timeOrigin + performance.now(),
      (latest?.at ?? 0) + 0.001,
    ),
    id: crypto.randomUUID(),
  };
  latest = claim;
  window.dispatchEvent(new CustomEvent(eventName, { detail: channel }));
  try {
    transport?.postMessage(claim);
  } catch {
    /* The storage event can still notify other tabs. */
  }
  try {
    localStorage.setItem(wireName, JSON.stringify(claim));
  } catch {
    /* Tab coordination also works when persistent storage is unavailable. */
  }
}

export function listenForAudioFocus(channel: Channel, suspend: () => void) {
  if (subscriptions++ === 0) {
    window.addEventListener("storage", onStorage);
    try {
      transport = new BroadcastChannel(wireName);
      transport.onmessage = (event) => receive(event.data);
    } catch {
      /* Older browsers use the storage event. */
    }
  }
  const listener = (event: Event) => {
    if ((event as CustomEvent<Channel | null>).detail !== channel) suspend();
  };
  window.addEventListener(eventName, listener);
  return () => {
    window.removeEventListener(eventName, listener);
    if (--subscriptions === 0) {
      window.removeEventListener("storage", onStorage);
      transport?.close();
      transport = undefined;
    }
  };
}
