"use client";
const signalKey = "dk:session-signal:v1";
type SignOut = { type: "signed-out"; id: string };
function signOut(value: unknown): value is SignOut {
  return (
    !!value &&
    typeof value === "object" &&
    "type" in value &&
    value.type === "signed-out" &&
    "id" in value &&
    typeof value.id === "string"
  );
}
/** The signal carries no account or authentication data. The server remains the
 * authority; this only dismisses stale views in tabs sharing the same cookies. */
export function announceSignOut() {
  const value: SignOut = { type: "signed-out", id: crypto.randomUUID() };
  try {
    const channel = new BroadcastChannel(signalKey);
    channel.postMessage(value);
    channel.close();
  } catch {}
  try {
    localStorage.setItem(signalKey, JSON.stringify(value));
  } catch {}
}
export function listenForSignOut(onSignOut: () => void) {
  let last = "",
    channel: BroadcastChannel | undefined;
  const receive = (value: unknown) => {
    if (signOut(value) && value.id !== last) {
      last = value.id;
      onSignOut();
    }
  };
  const storage = (event: StorageEvent) => {
    if (event.key === signalKey && event.newValue) {
      try {
        receive(JSON.parse(event.newValue));
      } catch {}
    }
  };
  window.addEventListener("storage", storage);
  try {
    channel = new BroadcastChannel(signalKey);
    channel.onmessage = (event) => receive(event.data);
  } catch {}
  return () => {
    window.removeEventListener("storage", storage);
    channel?.close();
  };
}
