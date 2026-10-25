import { useLayoutEffect, useRef, useState } from "react";

export interface Size {
  width: number;
  height: number;
}

/**
 * The element's rendered size in CSS px, kept current with a ResizeObserver. `fallback` stands in until it
 * has been measured, and wherever nothing is laid out (tests). Drawings sized from it map 1 unit to 1 px.
 */
export function useElementSize<T extends Element>(fallback: Size) {
  const ref = useRef<T>(null);
  const [size, setSize] = useState(fallback);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const read = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width > 0 && height > 0) {
        setSize((previous) => (Math.round(previous.width) === Math.round(width) && Math.round(previous.height) === Math.round(height) ? previous : { width, height }));
      }
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}
