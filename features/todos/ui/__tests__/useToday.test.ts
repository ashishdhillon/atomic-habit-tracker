import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useToday } from "../todos/useToday";

/**
 * Hook tests for useToday: the local date key rolls over at midnight, survives
 * a timer that fires early, and catches up after sleep via visibility/focus.
 */

// Wednesday 9 January 2030, 30 seconds before local midnight.
const EVENING = new Date(2030, 0, 9, 23, 59, 30);

describe("useToday", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(EVENING);
  });
  afterEach(() => vi.useRealTimers());

  it("returns today and rolls over just after local midnight", async () => {
    // Given: the hook mounted in the evening
    const { result } = renderHook(() => useToday());
    expect(result.current).toBe("2030-01-09");

    // When: midnight (plus the small buffer) passes
    await act(() => vi.advanceTimersByTimeAsync(31_000));

    // Then: it is Thursday
    expect(result.current).toBe("2030-01-10");
  });

  it("keeps today before midnight", async () => {
    // Given / When: time moves on but stays before midnight
    const { result } = renderHook(() => useToday());
    await act(() => vi.advanceTimersByTimeAsync(29_000));

    // Then: still Wednesday
    expect(result.current).toBe("2030-01-09");
  });

  it("reschedules when the timer fires before the day has changed", async () => {
    // Given: the hook mounted, then the clock is corrected back a minute (skew/NTP)
    const { result } = renderHook(() => useToday());
    vi.setSystemTime(new Date(2030, 0, 9, 23, 58, 30));

    // When: the first timer fires while it is still Wednesday
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(result.current).toBe("2030-01-09");

    // Then: a new timer still rolls over at the real midnight
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(result.current).toBe("2030-01-10");
  });

  it("catches up when the tab becomes visible after sleeping past midnight", () => {
    // Given: the hook mounted, then the laptop sleeps (no timers run) into the next morning
    const { result } = renderHook(() => useToday());
    vi.setSystemTime(new Date(2030, 0, 10, 8));

    // When: the tab becomes visible again
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    // Then: today is Thursday without waiting for the timer
    expect(result.current).toBe("2030-01-10");
  });

  it("catches up when the window regains focus", () => {
    // Given: the clock jumped to the next day while timers were throttled
    const { result } = renderHook(() => useToday());
    vi.setSystemTime(new Date(2030, 0, 10, 8));

    // When: the window is focused
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    // Then
    expect(result.current).toBe("2030-01-10");
  });

  it("stops listening once unmounted", () => {
    // Given: the hook mounted and then unmounted
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderHook(() => useToday());

    // When
    unmount();

    // Then: the focus listener is removed and no timer is left pending
    expect(remove).toHaveBeenCalledWith("focus", expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
  });
});
