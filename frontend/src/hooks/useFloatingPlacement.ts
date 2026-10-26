import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, DependencyList, RefObject } from "react";

const EDGE_PX = 8;
/** The floating box's 0.375rem margin from its blank (see .blank__tray / .blank__listbox). */
const GAP_PX = 6;

/** "left" and "right" align the box to that side of the blank; a number pins it that many px from the blank's left edge. */
export type FloatingAlignment = "left" | "right" | number;

export interface FloatingPlacement<T extends HTMLElement> {
  /** Attach to the floating element; its parent is the blank it floats under. */
  ref: RefObject<T | null>;
  /** Add `className` modifiers/attributes from these: `alignRight` for "right", `style` for a pinned offset, `side` for data-side. */
  alignRight: boolean;
  style: CSSProperties | undefined;
  side: "below" | "above";
}

/**
 * Where a box that floats under a blank (the k / m tray, the place suggestions) should sit.
 *
 * Horizontal: left-aligned to the blank if that fits the viewport, else right-aligned, else pinned to the viewport's
 * left margin. Vertical: below the blank unless that would cover the form's action row (the phone's decimal pad has no
 * return key, so "Find homes" is how it submits) or run past the visible viewport (the keyboard shrinks the visual
 * one), in which case above it. Re-evaluated whenever `deps` change, when the blank is resized (the typed text changes
 * its width and the sentence's wrapping, after this effect has run), on window resize / rotation and as the visual
 * viewport moves.
 */
export function useFloatingPlacement<T extends HTMLElement>(deps: DependencyList): FloatingPlacement<T> {
  const ref = useRef<T>(null);
  const [alignment, setAlignment] = useState<FloatingAlignment>("left");
  const [side, setSide] = useState<"below" | "above">("below");

  useLayoutEffect(() => {
    const element = ref.current;
    const blank = element?.parentElement;
    if (!element || !blank) return;
    const place = () => {
      const viewport = document.documentElement.clientWidth || window.innerWidth;
      const blankRect = blank.getBoundingClientRect();
      const rect = element.getBoundingClientRect();
      const width = rect.width;
      if (blankRect.left + width <= viewport - EDGE_PX) setAlignment("left");
      else if (blankRect.right - width >= EDGE_PX) setAlignment("right");
      else setAlignment(EDGE_PX - blankRect.left);

      const visual = window.visualViewport;
      let limit = visual ? visual.offsetTop + visual.height : window.innerHeight;
      const actions = blank.closest("form")?.querySelector(".sentence-actions")?.getBoundingClientRect();
      if (actions && (actions.width > 0 || actions.height > 0)) limit = Math.min(limit, actions.top);
      const bottomIfBelow = blankRect.bottom + GAP_PX + rect.height;
      setSide(limit > 0 && bottomIfBelow > limit ? "above" : "below");
    };
    place();
    window.addEventListener("resize", place);
    const visual = window.visualViewport;
    visual?.addEventListener("resize", place);
    visual?.addEventListener("scroll", place);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(blank);
    return () => {
      window.removeEventListener("resize", place);
      visual?.removeEventListener("resize", place);
      visual?.removeEventListener("scroll", place);
      observer?.disconnect();
    };
    // The caller owns the list: it names what should trigger a re-placement.
  }, deps);

  return {
    ref,
    alignRight: alignment === "right",
    style: typeof alignment === "number" ? { left: `${alignment}px` } : undefined,
    side,
  };
}
