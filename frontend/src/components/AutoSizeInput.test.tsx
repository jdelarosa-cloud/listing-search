import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AutoSizeInput } from "./AutoSizeInput";

// jsdom has no layout, so give the mirror span a width of 10px per character.
function stubMirrorWidth() {
  return vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const width = this.classList.contains("blank__mirror") ? (this.textContent ?? "").length * 10 : 0;
    return { width, height: 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON: () => ({}) };
  });
}

function Harness({ display }: { display?: string }) {
  const [value, setValue] = useState("");
  return <AutoSizeInput aria-label="City" value={value} placeholder="anywhere" display={display} onChange={(event) => setValue(event.target.value)} />;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AutoSizeInput", () => {
  it("measures the placeholder while empty, then the typed text, and sets the input's width from the mirror", async () => {
    stubMirrorWidth();
    const user = userEvent.setup();
    const { container } = render(<Harness />);
    const input = screen.getByLabelText("City");
    const mirror = container.querySelector(".blank__mirror")!;

    expect(mirror).toHaveTextContent("anywhere");
    expect(mirror).toHaveAttribute("aria-hidden", "true");
    expect(input).toHaveStyle({ width: "83px" });

    await user.type(input, "Reston");

    expect(mirror).toHaveTextContent("Reston");
    expect(input).toHaveStyle({ width: "63px" });
  });

  it("never grows past the maximum width", async () => {
    stubMirrorWidth();
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(screen.getByLabelText("City"), "x".repeat(100));

    expect(screen.getByLabelText("City")).toHaveStyle({ width: "640px" });
  });

  it("measures again once the web fonts have loaded", async () => {
    let fontWidth = 10;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const width = this.classList.contains("blank__mirror") ? fontWidth * (this.textContent ?? "").length : 0;
      return { width, height: 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON: () => ({}) };
    });
    let loaded!: () => void;
    const ready = new Promise<void>((resolve) => (loaded = resolve));
    Object.defineProperty(document, "fonts", { configurable: true, value: { ready } });

    try {
      render(<Harness />);
      expect(screen.getByLabelText("City")).toHaveStyle({ width: "83px" });

      fontWidth = 14;
      loaded();
      await ready;
      await vi.waitFor(() => expect(screen.getByLabelText("City")).toHaveStyle({ width: "115px" }));
    } finally {
      delete (document as { fonts?: unknown }).fonts;
    }
  });

  it("shows the display text while unfocused and the typed text while focused, measuring whichever is visible", async () => {
    stubMirrorWidth();
    const user = userEvent.setup();
    const { container } = render(<Harness display="$500,000" />);
    const input = screen.getByLabelText("City");

    await user.type(input, "500000");
    expect(container.querySelector(".blank__display")).toBeNull();
    expect(container.querySelector(".blank__mirror")).toHaveTextContent("500000");

    await user.tab();
    expect(container.querySelector(".blank__display")).toHaveTextContent("$500,000");
    expect(container.querySelector(".blank__mirror")).toHaveTextContent("$500,000");
    expect(input).toHaveValue("500000");
    expect(input).toHaveStyle({ width: "83px" });
  });
});
