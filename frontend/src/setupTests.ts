import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Vitest runs without globals, so Testing Library cannot auto-register its
// cleanup; unmount after every test so renders do not leak between tests.
afterEach(cleanup);

// jsdom does not implement scrolling and logs an error for every call; the
// detail page scrolls to the top when it opens.
window.scrollTo = () => {};

// jsdom has no PointerEvent, so fireEvent.pointerDown would drop clientX/clientY.
if (typeof window.PointerEvent === "undefined") {
  class PointerEventShim extends MouseEvent {
    readonly isPrimary: boolean;
    readonly pointerType: string;
    readonly pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.isPrimary = init.isPrimary ?? true;
      this.pointerType = init.pointerType ?? "mouse";
      this.pointerId = init.pointerId ?? 1;
    }
  }
  window.PointerEvent = PointerEventShim as unknown as typeof PointerEvent;
}
