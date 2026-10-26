import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SearchFormValues } from "../api/types";
import { SearchSentence, withMoneySuffix, type MoneySuffix } from "./SearchSentence";

const EMPTY: SearchFormValues = { minPrice: "", maxPrice: "", minBedrooms: "", city: "", keyword: "", targetBudget: "", pageSize: "12" };

function Harness({ onSubmit = () => {} }: { onSubmit?: () => void }) {
  const [values, setValues] = useState(EMPTY);
  return <SearchSentence values={values} errors={{}} errorsId="errors" onChange={setValues} onSubmit={onSubmit} onReset={() => {}} onClear={() => {}} />;
}

afterEach(() => {
  vi.restoreAllMocks();
});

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
    // Vitest cannot interrupt a synchronous test, so the run is sized for a backtracking regression to take
    // seconds (and fail the timeout) rather than hours (and hang the suite).
    const spaces = " ".repeat(4_000);
    for (const text of [`$${spaces}x`, `${spaces}-5`, `${spaces}$${spaces}x`, `5${spaces}x`]) {
      expect(withMoneySuffix(text, "k")).toBe(text);
    }
    expect(withMoneySuffix(`${spaces}$${spaces}5`, "k")).toBe(`${spaces}$${spaces}5k`);
  }, 1000);
});

describe("SearchSentence money blanks", () => {
  it("opens the number pad for money, the numeric pad for bedrooms, and text for the rest", () => {
    render(<Harness />);
    for (const label of ["Target budget (USD)", "Min price (USD)", "Max price (USD)"]) {
      expect(screen.getByLabelText(label)).toHaveAttribute("inputmode", "decimal");
    }
    expect(screen.getByLabelText("Min bedrooms")).toHaveAttribute("inputmode", "numeric");
    expect(screen.getByLabelText("City")).toHaveAttribute("inputmode", "text");
  });

  it("shows the k / m buttons while a money blank has focus and hides them on blur", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.queryByRole("button", { name: "Thousands (k)" })).not.toBeInTheDocument();

    await user.click(screen.getByLabelText("Target budget (USD)"));
    expect(screen.getByRole("button", { name: "Thousands (k)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Millions (m)" })).toBeInTheDocument();

    await user.click(screen.getByLabelText("City"));
    expect(screen.queryByRole("button", { name: "Thousands (k)" })).not.toBeInTheDocument();
  });

  it("has no tray on the other blanks", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByLabelText("City"));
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
    function stubLayout(blankLeft: number, blankRight: number, trayWidth: number, viewport: number) {
      vi.stubGlobal("innerWidth", viewport);
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        const blank = this.classList.contains("blank");
        const tray = this.classList.contains("blank__tray");
        const left = blank ? blankLeft : 0;
        const width = blank ? blankRight - blankLeft : tray ? trayWidth : 0;
        return { width, height: 0, top: 0, left, right: left + width, bottom: 0, x: left, y: 0, toJSON: () => ({}) };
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
  });
});
