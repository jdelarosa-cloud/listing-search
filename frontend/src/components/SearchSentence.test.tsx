import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { SearchFormValues } from "../api/types";
import { SearchSentence, withMoneySuffix, type MoneySuffix } from "./SearchSentence";

const EMPTY: SearchFormValues = { minPrice: "", maxPrice: "", minBedrooms: "", city: "", keyword: "", targetBudget: "", pageSize: "12" };

function Harness({ onSubmit = () => {} }: { onSubmit?: () => void }) {
  const [values, setValues] = useState(EMPTY);
  return <SearchSentence values={values} errors={{}} errorsId="errors" onChange={setValues} onSubmit={onSubmit} onReset={() => {}} onClear={() => {}} />;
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
  ])("%j + %s gives %j", (value, suffix, expected) => {
    expect(withMoneySuffix(value, suffix)).toBe(expected);
  });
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
});
