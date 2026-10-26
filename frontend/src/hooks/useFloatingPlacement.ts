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

export interface FloatingOptions {
  /**
   * Open above rather than cover the form's action row ("Find homes"). True for the k / m tray, whose decimal pad has no
   * return key. False for a list the user can dismiss and pick from: it opens below by default, above only when it
   * does not fit below but does fit above, and its height is capped to the room on the side it opens (it scrolls).
   */
  avoidActions: boolean;
  /** With `avoidActions: false`: the tallest the box may be, in px, before the room on its side caps it further. */
  maxHeight?: number;
}

const TRAY: FloatingOptions = { avoidActions: true };

/**
 * Where a box that floats under a blank (the k / m tray, the place suggestions) should sit.
 *
 * Horizontal: left-aligned to the blank if that fits the viewport, else right-aligned, else pinned to the viewport's
 * left margin. Vertical: below the blank unless that would cover the form's action row (the phone's decimal pad has no
 * return key, so "Find homes" is how it submits) or run past the visible viewport (the keyboard shrinks the visual
 * one), in which case above it. Re-evaluated whenever `deps` change, when the blank is resized (the typed text changes
 * its width and the sentence's wrapping, after this effect has run), on window resize / rotation and as the visual
 * viewport moves. See `FloatingOptions` for the suggestions list's different vertical rule.
 */
export function useFloatingPlacement<T extends HTMLElement>(
  deps: DependencyList,
  options: FloatingOptions = TRAY,
): FloatingPlacement<T> {
  const ref = useRef<T>(null);
  const [alignment, setAlignment] = useState<FloatingAlignment>("left");
  const [side, setSide] = useState<"below" | "above">("below");
  const [maxHeight, setMaxHeight] = useState<number | undefined>(undefined);
  const { avoidActions, maxHeight: cap } = options;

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
      const top = visual ? visual.offsetTop : 0;
      const bottom = visual ? visual.offsetTop + visual.height : window.innerHeight;
      if (avoidActions) {
        let limit = bottom;
        const actions = blank.closest("form")?.querySelector(".sentence-actions")?.getBoundingClientRect();
        if (actions && (actions.width > 0 || actions.height > 0)) limit = Math.min(limit, actions.top);
        const bottomIfBelow = blankRect.bottom + GAP_PX + rect.height;
        setSide(limit > 0 && bottomIfBelow > limit ? "above" : "below");
        return;
      }
      // A list: its natural height (a capped, scrolling box reports less than its content), then the room each side has.
      const borders = element.offsetHeight - element.clientHeight;
      const wanted = Math.min(Math.max(rect.height, element.scrollHeight + borders), cap ?? Infinity);
      const roomBelow = Math.max(0, bottom - blankRect.bottom - GAP_PX - EDGE_PX);
      const roomAbove = Math.max(0, blankRect.top - top - GAP_PX - EDGE_PX);
      const below = wanted <= roomBelow || (wanted > roomAbove && roomBelow >= roomAbove);
      setSide(below ? "below" : "above");
      setMaxHeight(Math.floor(Math.min(cap ?? Infinity, below ? roomBelow : roomAbove)));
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

  const style: CSSProperties = {};
  if (typeof alignment === "number") style.left = `${alignment}px`;
  if (maxHeight !== undefined) style.maxHeight = `${maxHeight}px`;
  return {
    ref,
    alignRight: alignment === "right",
    style: Object.keys(style).length > 0 ? style : undefined,
    side,
  };
}
