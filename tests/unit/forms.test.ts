import { describe, expect, it, vi } from "vitest";
import { submitOnEnter } from "@/lib/forms";

function keyEvent({
  key = "Enter",
  shiftKey = false,
  isComposing = false,
}: {
  key?: string;
  shiftKey?: boolean;
  isComposing?: boolean;
} = {}) {
  const requestSubmit = vi.fn();
  const preventDefault = vi.fn();
  const event = {
    key,
    shiftKey,
    nativeEvent: { isComposing },
    currentTarget: { form: { requestSubmit } },
    preventDefault,
  } as unknown as Parameters<typeof submitOnEnter>[0];

  return { event, requestSubmit, preventDefault };
}

describe("submitOnEnter", () => {
  it("submits the nearest form on Enter", () => {
    const { event, requestSubmit, preventDefault } = keyEvent();

    submitOnEnter(event);

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(requestSubmit).toHaveBeenCalledOnce();
  });

  it("keeps Shift+Enter available for a newline", () => {
    const { event, requestSubmit, preventDefault } = keyEvent({
      shiftKey: true,
    });

    submitOnEnter(event);

    expect(preventDefault).not.toHaveBeenCalled();
    expect(requestSubmit).not.toHaveBeenCalled();
  });

  it("does not submit an IME composition candidate", () => {
    const { event, requestSubmit, preventDefault } = keyEvent({
      isComposing: true,
    });

    submitOnEnter(event);

    expect(preventDefault).not.toHaveBeenCalled();
    expect(requestSubmit).not.toHaveBeenCalled();
  });
});
