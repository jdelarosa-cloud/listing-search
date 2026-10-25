import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useCarousel, useSwipe } from "./useCarousel";

describe("useCarousel", () => {
  it("wraps from the last photo to the first and from the first to the last", () => {
    const { result } = renderHook(() => useCarousel(3));

    act(() => result.current.prev());
    expect(result.current.index).toBe(2);
    act(() => result.current.next());
    expect(result.current.index).toBe(0);
    act(() => result.current.next());
    act(() => result.current.next());
    expect(result.current.index).toBe(2);
    act(() => result.current.next());
    expect(result.current.index).toBe(0);
  });

  it("clamps goTo into range", () => {
    const { result } = renderHook(() => useCarousel(4));

    act(() => result.current.goTo(2));
    expect(result.current.index).toBe(2);
    act(() => result.current.goTo(99));
    expect(result.current.index).toBe(3);
    act(() => result.current.goTo(-5));
    expect(result.current.index).toBe(0);
  });

  it.each([0, 1])("does nothing with %i photos", (count) => {
    const { result } = renderHook(() => useCarousel(count));

    act(() => result.current.next());
    act(() => result.current.prev());
    act(() => result.current.goTo(3));
    expect(result.current.index).toBe(0);
  });

  it("returns to the first photo when the count changes", () => {
    const { result, rerender } = renderHook(({ count }) => useCarousel(count), { initialProps: { count: 5 } });
    act(() => result.current.goTo(3));
    expect(result.current.index).toBe(3);

    rerender({ count: 7 });
    expect(result.current.index).toBe(0);
    act(() => result.current.next());
    expect(result.current.index).toBe(1);
  });
});

describe("useSwipe", () => {
  function Surface({ onLeft, onRight }: { onLeft: () => void; onRight: () => void }) {
    return <div data-testid="surface" {...useSwipe(onLeft, onRight)} />;
  }

  function drag(from: [number, number], to: [number, number]) {
    const surface = screen.getByTestId("surface");
    fireEvent.pointerDown(surface, { clientX: from[0], clientY: from[1] });
    fireEvent.pointerUp(surface, { clientX: to[0], clientY: to[1] });
  }

  function setup() {
    const onLeft = vi.fn();
    const onRight = vi.fn();
    render(<Surface onLeft={onLeft} onRight={onRight} />);
    return { onLeft, onRight };
  }

  it("ignores right-button drags and non-primary pointers", () => {
    const { onLeft, onRight } = setup();
    const surface = screen.getByTestId("surface");

    fireEvent.pointerDown(surface, { clientX: 200, clientY: 100, button: 2 });
    fireEvent.pointerUp(surface, { clientX: 100, clientY: 100 });
    fireEvent.pointerDown(surface, { clientX: 200, clientY: 100, isPrimary: false, pointerType: "touch" });
    fireEvent.pointerUp(surface, { clientX: 100, clientY: 100 });

    expect(onLeft).not.toHaveBeenCalled();
    expect(onRight).not.toHaveBeenCalled();
  });

  it("calls onLeft for a 60 px drag to the left and onRight for one to the right", () => {
    const { onLeft, onRight } = setup();

    drag([200, 100], [140, 100]);
    expect(onLeft).toHaveBeenCalledTimes(1);
    expect(onRight).not.toHaveBeenCalled();

    drag([100, 100], [160, 105]);
    expect(onRight).toHaveBeenCalledTimes(1);
  });

  it("ignores a 20 px drag and a mostly vertical drag", () => {
    const { onLeft, onRight } = setup();

    drag([200, 100], [180, 100]);
    drag([200, 100], [150, 220]);
    expect(onLeft).not.toHaveBeenCalled();
    expect(onRight).not.toHaveBeenCalled();
  });

  it("ignores a drag that was cancelled", () => {
    const { onLeft } = setup();
    const surface = screen.getByTestId("surface");

    fireEvent.pointerDown(surface, { clientX: 200, clientY: 100 });
    fireEvent.pointerCancel(surface);
    fireEvent.pointerUp(surface, { clientX: 100, clientY: 100 });
    expect(onLeft).not.toHaveBeenCalled();
  });

  it("ignores a pointer-up from a different pointer than the one that started the swipe", () => {
    const { onLeft, onRight } = setup();
    const surface = screen.getByTestId("surface");

    fireEvent.pointerDown(surface, { clientX: 200, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 100, clientY: 100, pointerId: 2 });
    expect(onLeft).not.toHaveBeenCalled();
    expect(onRight).not.toHaveBeenCalled();
    // The original pointer can still finish the swipe afterwards.
    fireEvent.pointerUp(surface, { clientX: 100, clientY: 100, pointerId: 1 });
    expect(onLeft).toHaveBeenCalledTimes(1);
  });
});
