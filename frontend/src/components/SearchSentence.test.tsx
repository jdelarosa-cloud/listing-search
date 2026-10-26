import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SearchFormValues } from "../api/types";
import { SearchSentence, withMoneySuffix, type MoneySuffix } from "./SearchSentence";

const EMPTY: SearchFormValues = { minPrice: "", maxPrice: "", minBedrooms: "", location: "", keyword: "", targetBudget: "", pageSize: "12" };

function Harness({ onSubmit = () => {} }: { onSubmit?: () => void }) {
  const [values, setValues] = useState(EMPTY);
  return <SearchSentence values={values} errors={{}} errorsId="errors" onChange={setValues} onSubmit={onSubmit} onReset={() => {}} onClear={() => {}} />;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const SPEED_STEPS = [250, 500, 1_000, 2_000, 4_000];
const SPEED_BUDGET_MS = 50;

/**
 * Vitest cannot interrupt a synchronous test, so a backtracking regression would hang rather than fail if run at the
 * largest size. Growing the input step by step fails at the first step over budget, which a regression reaches in well
 * under a second.
 */
function expectFastAtEverySize(shapes: ((spaces: string) => () => void)[]) {
  shapes.forEach((shape, index) => {
    for (const size of SPEED_STEPS) {
      const run = shape(" ".repeat(size));
      const start = performance.now();
      run();
      const elapsed = performance.now() - start;
      expect(elapsed, `shape ${index} with ${size} spaces took ${elapsed.toFixed(0)} ms`).toBeLessThan(SPEED_BUDGET_MS);
    }
  });
}

describe("withMoneySuffix", () => {
  it.each<[string, MoneySuffix, string]>([
    ["60", "k", "60k"],
    ["60k", "m", "60m"],
    ["60k", "k", "60"],
    ["60 K", "k", "60"],
    ["$60", "k", "$60k"],
    ["1.5", "m", "1.5m"],
    ["", "k", ""],
    ["abc", "k", "abc"],
    ["k", "k", "k"],
    ["+60", "k", "+60"],
    ["-5", "m", "-5"],
    ["60 000", "k", "60 000"],
    ["60km", "k", "60km"],
    ["abc1", "k", "abc1"],
  ])("%j + %s gives %j", (value, suffix, expected) => {
    expect(withMoneySuffix(value, suffix)).toBe(expected);
  });
});

describe("withMoneySuffix speed", () => {
  it("stays fast on long runs of spaces", () => {
    const unchanged = (make: (spaces: string) => string) => (spaces: string) => () => {
      const text = make(spaces);
      expect(withMoneySuffix(text, "k")).toBe(text);
    };
    expectFastAtEverySize([
      unchanged((s) => `$${s}x`),
      unchanged((s) => `${s}-5`),
      unchanged((s) => `${s}$${s}x`),
      unchanged((s) => `5${s}x`),
      (s) => () => expect(withMoneySuffix(`${s}$${s}5`, "k")).toBe(`${s}$${s}5k`),
    ]);
  });
});

describe("SearchSentence money blanks", () => {
  it("opens the number pad for money, the numeric pad for bedrooms, and text for the rest", () => {
    render(<Harness />);
    for (const label of ["Target budget (USD)", "Min price (USD)", "Max price (USD)"]) {
      expect(screen.getByLabelText(label)).toHaveAttribute("inputmode", "decimal");
    }
    expect(screen.getByLabelText("Min bedrooms")).toHaveAttribute("inputmode", "numeric");
    expect(screen.getByLabelText("Location")).toHaveAttribute("inputmode", "text");
  });

  it("shows the k / m buttons while a money blank has focus and hides them on blur", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.queryByRole("button", { name: "Thousands (k)" })).not.toBeInTheDocument();

    await user.click(screen.getByLabelText("Target budget (USD)"));
    expect(screen.getByRole("button", { name: "Thousands (k)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Millions (m)" })).toBeInTheDocument();

    await user.click(screen.getByLabelText("Location"));
    expect(screen.queryByRole("button", { name: "Thousands (k)" })).not.toBeInTheDocument();
  });

  it("has no tray on the other blanks", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByLabelText("Location"));
    expect(screen.queryByRole("button", { name: "Thousands (k)" })).not.toBeInTheDocument();
  });

  it("disables both buttons while the blank has no digits", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByLabelText("Target budget (USD)"));
    expect(screen.getByRole("button", { name: "Thousands (k)" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Millions (m)" })).toBeDisabled();
  });

  it("sets, switches and removes the suffix without taking focus from the input", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByLabelText("Target budget (USD)");
    await user.type(input, "60");

    const thousands = screen.getByRole("button", { name: "Thousands (k)" });
    const millions = screen.getByRole("button", { name: "Millions (m)" });
    expect(thousands).toHaveAttribute("type", "button");
    expect(thousands).toHaveAttribute("aria-pressed", "false");

    await user.click(thousands);
    expect(input).toHaveFocus();
    expect(input).toHaveValue("60k");
    expect(thousands).toHaveAttribute("aria-pressed", "true");

    await user.click(millions);
    expect(input).toHaveValue("60m");
    expect(input).toHaveFocus();
    expect(millions).toHaveAttribute("aria-pressed", "true");
    expect(thousands).toHaveAttribute("aria-pressed", "false");

    await user.click(millions);
    expect(input).toHaveValue("60");
    expect(millions).toHaveAttribute("aria-pressed", "false");
  });

  it("cancels the default of pointerdown and mousedown so focus stays put", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByLabelText("Target budget (USD)"), "5");
    const button = screen.getByRole("button", { name: "Thousands (k)" });
    expect(fireEvent.pointerDown(button)).toBe(false);
    expect(fireEvent.mouseDown(button)).toBe(false);
  });

  it("keeps the tray while a keyboard user tabs onto its buttons, and never submits", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText("Target budget (USD)"), "7");
    await user.tab();
    expect(screen.getByRole("button", { name: "Thousands (k)" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByLabelText("Target budget (USD)")).toHaveValue("7k");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("disables k / m for text a suffix cannot scale", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByLabelText("Target budget (USD)");
    await user.click(input);
    for (const text of ["+60", "-5", "60 000", "60km", "abc1", ""]) {
      await user.clear(input);
      if (text) await user.type(input, text);
      expect(screen.getByRole("button", { name: "Thousands (k)" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Millions (m)" })).toBeDisabled();
    }
    await user.clear(input);
    await user.type(input, "60");
    expect(screen.getByRole("button", { name: "Thousands (k)" })).toBeEnabled();
  });

  it("cancels pointerdown / mousedown on the tray itself, not just its buttons", async () => {
    const user = userEvent.setup();
    const { container } = render(<Harness />);
    await user.click(screen.getByLabelText("Target budget (USD)"));
    const tray = container.querySelector(".blank__tray")!;
    expect(fireEvent.pointerDown(tray)).toBe(false);
    expect(fireEvent.mouseDown(tray)).toBe(false);
  });

  it("returns focus to the input when the focused tray button becomes disabled", async () => {
    const user = userEvent.setup();
    const props = { errors: {}, errorsId: "errors", onChange: () => {}, onSubmit: () => {}, onReset: () => {}, onClear: () => {} };
    const { rerender } = render(<SearchSentence values={{ ...EMPTY, targetBudget: "7" }} {...props} />);
    await user.click(screen.getByLabelText("Target budget (USD)"));
    await user.tab();
    expect(screen.getByRole("button", { name: "Thousands (k)" })).toHaveFocus();
    rerender(<SearchSentence values={EMPTY} {...props} />);
    expect(screen.getByLabelText("Target budget (USD)")).toHaveFocus();
  });

  describe("tray placement", () => {
    interface Layout {
      blankBottom?: number;
      trayHeight?: number;
      /** Top of the form's action row; the default places it far below everything. */
      actionsTop?: number;
      innerHeight?: number;
    }

    function stubLayout(blankLeft: number, blankRight: number, trayWidth: number, viewport: number, layout: Layout = {}) {
      const { blankBottom = 40, trayHeight = 50, actionsTop = 2_000, innerHeight = 800 } = layout;
      vi.stubGlobal("innerWidth", viewport);
      vi.stubGlobal("innerHeight", innerHeight);
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        const blank = this.classList.contains("blank");
        const tray = this.classList.contains("blank__tray");
        const actions = this.classList.contains("sentence-actions");
        const left = blank ? blankLeft : 0;
        const width = blank ? blankRight - blankLeft : tray ? trayWidth : actions ? 300 : 0;
        const top = actions ? actionsTop : 0;
        const height = tray ? trayHeight : actions ? 44 : 0;
        const bottom = blank ? blankBottom : top + height;
        return { width, height, top, left, right: left + width, bottom, x: left, y: top, toJSON: () => ({}) };
      });
    }

    async function openTray(container: HTMLElement) {
      await userEvent.setup().click(screen.getByLabelText("Target budget (USD)"));
      return container.querySelector<HTMLElement>(".blank__tray")!;
    }

    it("aligns left to the blank when that fits the viewport", async () => {
      stubLayout(100, 160, 120, 400);
      const { container } = render(<Harness />);
      const tray = await openTray(container);
      expect(tray).not.toHaveClass("blank__tray--right");
      expect(tray.style.left).toBe("");
    });

    it("aligns right when left alignment would pass the right edge", async () => {
      stubLayout(300, 360, 120, 400);
      const { container } = render(<Harness />);
      expect(await openTray(container)).toHaveClass("blank__tray--right");
    });

    it("pins to the viewport's left margin when neither alignment fits", async () => {
      stubLayout(20, 60, 120, 130);
      const { container } = render(<Harness />);
      expect((await openTray(container)).style.left).toBe("-12px");
    });

    it("re-evaluates on window resize", async () => {
      stubLayout(100, 160, 120, 400);
      const { container } = render(<Harness />);
      const tray = await openTray(container);
      expect(tray).not.toHaveClass("blank__tray--right");
      stubLayout(100, 160, 120, 200);
      fireEvent(window, new Event("resize"));
      expect(tray).toHaveClass("blank__tray--right");
    });

    it("opens below the blank when there is room above the action row and the viewport's bottom", async () => {
      stubLayout(100, 160, 120, 400, { actionsTop: 300 });
      const { container } = render(<Harness />);
      expect(await openTray(container)).toHaveAttribute("data-side", "below");
    });

    it("opens above the blank when below would cover the action row", async () => {
      stubLayout(100, 160, 120, 400, { actionsTop: 80 });
      const { container } = render(<Harness />);
      expect(await openTray(container)).toHaveAttribute("data-side", "above");
    });

    it("opens above the blank when below would run past the viewport's bottom", async () => {
      stubLayout(100, 160, 120, 400, { innerHeight: 90 });
      const { container } = render(<Harness />);
      expect(await openTray(container)).toHaveAttribute("data-side", "above");
    });

    describe("with a visual viewport", () => {
      function stubVisualViewport(height: number, offsetTop = 0) {
        const visual = Object.assign(new EventTarget(), { height, offsetTop });
        vi.stubGlobal("visualViewport", visual);
        return visual;
      }

      it("follows the keyboard: above when the visual viewport shrinks, below when it grows back", async () => {
        stubLayout(100, 160, 120, 400, { innerHeight: 800 });
        const visual = stubVisualViewport(800);
        const { container } = render(<Harness />);
        const tray = await openTray(container);
        expect(tray).toHaveAttribute("data-side", "below");
        visual.height = 90; // the iOS keyboard came up
        act(() => void visual.dispatchEvent(new Event("resize")));
        expect(tray).toHaveAttribute("data-side", "above");
        visual.height = 800;
        act(() => void visual.dispatchEvent(new Event("resize")));
        expect(tray).toHaveAttribute("data-side", "below");
        visual.offsetTop = -720; // the visual viewport scrolled, so its bottom edge moved up
        act(() => void visual.dispatchEvent(new Event("scroll")));
        expect(tray).toHaveAttribute("data-side", "above");
      });

      it("adds and removes its listeners in balance", async () => {
        stubLayout(100, 160, 120, 400);
        const visual = stubVisualViewport(800);
        const add = vi.spyOn(visual, "addEventListener");
        const remove = vi.spyOn(visual, "removeEventListener");
        const { unmount } = render(<Harness />);
        const user = userEvent.setup();
        await user.click(screen.getByLabelText("Target budget (USD)"));
        await user.type(screen.getByLabelText("Target budget (USD)"), "12");
        await user.click(screen.getByLabelText("Min price (USD)"));
        expect(add.mock.calls.length).toBeGreaterThan(0);
        unmount();
        expect(remove.mock.calls.length).toBe(add.mock.calls.length);
      });
    });

    describe("as the typed width is applied", () => {
      const VIEWPORT = 375;
      const TRAY = 102;
      const CLEAR = 30;
      const WRAP_AT = 78; // the blank sits at x 290 until its input is wider than this, then wraps to the line start

      function blankGeometry(blank: HTMLElement) {
        const width = parseFloat(blank.querySelector("input")!.style.width) || 0;
        const left = width > WRAP_AT ? 16 : 290;
        return { left, right: left + width + CLEAR };
      }

      it("places the tray from the blank's final width, not the previous keystroke's", async () => {
        const observers = new Set<() => void>();
        class FakeResizeObserver {
          constructor(private callback: () => void) {}
          observe() {
            observers.add(this.callback);
          }
          disconnect() {
            observers.delete(this.callback);
          }
          unobserve() {}
        }
        vi.stubGlobal("ResizeObserver", FakeResizeObserver);
        vi.stubGlobal("innerWidth", VIEWPORT);
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
          let left = 0;
          let width = 0;
          if (this.classList.contains("blank__mirror")) width = (this.textContent?.length ?? 0) * 10;
          else if (this.classList.contains("blank__tray")) width = TRAY;
          else if (this.classList.contains("blank")) {
            const geometry = blankGeometry(this);
            left = geometry.left;
            width = geometry.right - geometry.left;
          }
          return { width, height: 0, top: 0, left, right: left + width, bottom: 0, x: left, y: 0, toJSON: () => ({}) };
        });
        // What a browser does after layout: tell every observer the observed boxes changed.
        const afterLayout = () => act(() => observers.forEach((callback) => callback()));

        const user = userEvent.setup();
        const { container, unmount } = render(<Harness />);
        const input = screen.getByLabelText("Target budget (USD)");
        await user.click(input);
        const tray = container.querySelector<HTMLElement>(".blank__tray")!;

        await user.type(input, "1");
        afterLayout();
        expect(blankGeometry(input.closest<HTMLElement>(".blank")!).left).toBe(290);
        expect(tray).toHaveClass("blank__tray--right"); // 290 + 102 passes the right edge

        await user.type(input, "2345");
        afterLayout();
        expect(tray).toHaveClass("blank__tray--right");

        await user.type(input, "6"); // this keystroke wraps the blank to the line start
        afterLayout();
        expect(blankGeometry(input.closest<HTMLElement>(".blank")!).left).toBe(16);
        expect(tray).not.toHaveClass("blank__tray--right");

        unmount();
        expect(observers.size).toBe(0);
      });
    });
  });
});
