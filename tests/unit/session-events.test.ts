import { afterEach, describe, expect, it, vi } from "vitest";
import { announceSignOut, listenForSignOut } from "@/lib/session-events";
class StorageChange extends Event {
  constructor(
    public key: string,
    public newValue: string | null,
  ) {
    super("storage");
  }
}
class Channel {
  static all: Channel[] = [];
  onmessage?: (event: { data: unknown }) => void;
  closed = false;
  constructor(public name: string) {
    Channel.all.push(this);
  }
  postMessage(data: unknown) {
    for (const other of Channel.all)
      if (other !== this && !other.closed && other.name === this.name)
        other.onmessage?.({ data });
  }
  close() {
    this.closed = true;
  }
}
function setup() {
  const win = new EventTarget(),
    setItem = vi.fn();
  vi.stubGlobal("window", win);
  vi.stubGlobal("localStorage", { setItem });
  vi.stubGlobal("BroadcastChannel", Channel);
  return { win, setItem };
}
afterEach(() => {
  vi.unstubAllGlobals();
  Channel.all = [];
});
describe("same-origin sign-out signal", () => {
  it("reaches another tab without carrying credentials and ignores the duplicate storage notification", () => {
    const { win, setItem } = setup(),
      receive = vi.fn(),
      stop = listenForSignOut(receive);
    announceSignOut();
    expect(receive).toHaveBeenCalledOnce();
    const [key, value] = setItem.mock.calls[0]!;
    expect(JSON.parse(value)).toEqual({
      type: "signed-out",
      id: expect.any(String),
    });
    win.dispatchEvent(new StorageChange(key, value));
    expect(receive).toHaveBeenCalledOnce();
    stop();
    win.dispatchEvent(
      new StorageChange(
        key,
        JSON.stringify({ type: "signed-out", id: "later" }),
      ),
    );
    expect(receive).toHaveBeenCalledOnce();
  });
  it("uses storage events when BroadcastChannel is unavailable and rejects unrelated values", () => {
    const { win } = setup();
    vi.stubGlobal(
      "BroadcastChannel",
      class {
        constructor() {
          throw Error("unsupported");
        }
      },
    );
    const receive = vi.fn(),
      stop = listenForSignOut(receive);
    win.dispatchEvent(
      new StorageChange(
        "dk:session-signal:v1",
        '{"type":"unrelated","id":"x"}',
      ),
    );
    win.dispatchEvent(new StorageChange("dk:session-signal:v1", "invalid"));
    win.dispatchEvent(
      new StorageChange("another-key", '{"type":"signed-out","id":"x"}'),
    );
    expect(receive).not.toHaveBeenCalled();
    win.dispatchEvent(
      new StorageChange(
        "dk:session-signal:v1",
        '{"type":"signed-out","id":"valid"}',
      ),
    );
    expect(receive).toHaveBeenCalledOnce();
    stop();
  });
  it("still notifies through BroadcastChannel when persistent storage is blocked", () => {
    setup();
    vi.stubGlobal("localStorage", {
      setItem: () => {
        throw Error("blocked");
      },
    });
    const receive = vi.fn(),
      stop = listenForSignOut(receive);
    expect(() => announceSignOut()).not.toThrow();
    expect(receive).toHaveBeenCalledOnce();
    stop();
  });
});
