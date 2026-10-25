import { useCallback, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

interface CarouselState {
  count: number;
  index: number;
}

export function useCarousel(count: number) {
  const [state, setState] = useState<CarouselState>({ count, index: 0 });
  // A changed count means a different photo set, so the stored index no longer applies.
  const index = state.count === count ? state.index : 0;

  const update = useCallback(
    (step: (current: number) => number) => {
      setState((prev) => {
        const current = prev.count === count ? prev.index : 0;
        const nextIndex = count <= 1 ? 0 : step(current);
        return nextIndex === current && prev.count === count ? prev : { count, index: nextIndex };
      });
    },
    [count],
  );

  const next = useCallback(() => update((i) => (i + 1) % count), [update, count]);
  const prev = useCallback(() => update((i) => (i - 1 + count) % count), [update, count]);
  const goTo = useCallback(
    (target: number) => update(() => Math.min(Math.max(Math.trunc(target), 0), count - 1)),
    [update, count],
  );

  return { index, next, prev, goTo };
}

const SWIPE_MIN_DISTANCE = 40;

/** Horizontal swipe (touch, pen or mouse drag): left calls onLeft, right calls onRight. */
export function useSwipe(onLeft: () => void, onRight: () => void) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);

  const onPointerDown = useCallback((event: ReactPointerEvent) => {
    // A second finger or a non-left mouse button is not a swipe and must not overwrite the origin.
    if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    start.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
  }, []);

  const onPointerUp = useCallback(
    (event: ReactPointerEvent) => {
      const origin = start.current;
      // Another pointer lifting must not finish (or cancel) this swipe.
      if (!origin || origin.id !== event.pointerId) return;
      start.current = null;
      const dx = event.clientX - origin.x;
      const dy = event.clientY - origin.y;
      if (Math.abs(dx) < SWIPE_MIN_DISTANCE || Math.abs(dx) <= Math.abs(dy)) return;
      if (dx < 0) onLeft();
      else onRight();
    },
    [onLeft, onRight],
  );

  const onPointerCancel = useCallback(() => {
    start.current = null;
  }, []);

  return { onPointerDown, onPointerUp, onPointerCancel };
}
