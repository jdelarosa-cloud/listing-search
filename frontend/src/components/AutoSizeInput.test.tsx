import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AutoSizeInput, clampBlankWidth } from "./AutoSizeInput";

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
    expect(container.querySelector(".blank__mirror--display")).toHaveTextContent("$500,000");
    expect(input).toHaveValue("500000");
    expect(input).toHaveStyle({ width: "83px" });
  });

  it("keeps the same width focused and unfocused for a money value, using the wider of raw and formatted text", async () => {
    stubMirrorWidth();
    const user = userEvent.setup();
    render(<Harness display="$500,000" />);
    const input = screen.getByLabelText("City");

    await user.type(input, "500000");
    const focusedWidth = (input as HTMLElement).style.width;
    await user.tab();
    const blurredWidth = (input as HTMLElement).style.width;

    expect(focusedWidth).toBe("83px");
    expect(blurredWidth).toBe(focusedWidth);
    await user.click(input);
    expect((input as HTMLElement).style.width).toBe(focusedWidth);
  });

  it("clamps the width to the sentence's width less the × and its gap", async () => {
    stubMirrorWidth();
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("sentence") ? 200 : 0;
    });
    const user = userEvent.setup();
    render(
      <p className="sentence">
        <span className="blank">
          <Harness />
          <button type="button" className="blank__clear">
            x
          </button>
        </span>
      </p>,
    );
    const input = screen.getByLabelText("City");

    await user.type(input, "x".repeat(50));

    // 200 sentence - 0 (the stubbed × is 0 wide) - 4 ring room.
    expect(input).toHaveStyle({ width: "196px" });
  });

  it("also sets aside the rest of a no-wrap phrase the blank sits in", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      let width = 0;
      if (this.classList.contains("blank__mirror")) width = (this.textContent ?? "").length * 10;
      else if (this.classList.contains("sentence__unit")) width = 300;
      else if (this.classList.contains("blank")) width = 100;
      return { width, height: 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON: () => ({}) };
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("sentence") ? 400 : 0;
    });
    const user = userEvent.setup();
    render(
      <p className="sentence">
        <span className="sentence__unit">
          with{" "}
          <span className="blank">
            <Harness />
          </span>
          + bedrooms.
        </span>
      </p>,
    );
    const input = screen.getByLabelText("City");

    await user.type(input, "x".repeat(50));

    // 400 sentence - (300 phrase - 100 blank) rest of the phrase - 4 ring room.
    expect(input).toHaveStyle({ width: "196px" });
  });
});

describe("clampBlankWidth", () => {
  it.each([
    [100, null, 103],
    [100, 0, 103],
    [100, 500, 103],
    [100, 80, 80],
    [100, 80.9, 80],
    [1000, null, 640],
    [1000, 900, 640],
  ])("clamps a %d px text with %s px available to %d", (text, available, expected) => {
    expect(clampBlankWidth(text, available)).toBe(expected);
  });

  describe("prefix", () => {
    function Prefixed({ initial = "" }: { initial?: string }) {
      const [value, setValue] = useState(initial);
      return <AutoSizeInput aria-label="Budget" value={value} placeholder="any budget" prefix="$" onChange={(event) => setValue(event.target.value)} />;
    }

    it("is drawn only while focused, hidden from assistive technology, and is not part of the value", async () => {
      const user = userEvent.setup();
      const { container } = render(<Prefixed initial="60" />);
      const input = screen.getByLabelText("Budget");
      expect(container.querySelector(".blank__prefix")).toBeNull();

      await user.click(input);
      const prefix = container.querySelector(".blank__prefix")!;
      expect(prefix).toHaveTextContent("$");
      expect(prefix).toHaveAttribute("aria-hidden", "true");
      expect(input).toHaveValue("60");

      await user.tab();
      expect(container.querySelector(".blank__prefix")).toBeNull();
    });

    it("measures a value the formatter cannot format with the prefix whether focused or not, so the × never moves", async () => {
      stubMirrorWidth();
      const user = userEvent.setup();
      render(<Prefixed initial="1,00" />);
      const input = screen.getByLabelText("Budget");
      expect(input.style.width).toBe("53px");
      await user.click(input);
      expect(input.style.width).toBe("53px");
      await user.tab();
      expect(input.style.width).toBe("53px");
    });

    it("measures only the placeholder for an empty blurred blank", () => {
      stubMirrorWidth();
      render(<Prefixed />);
      expect(screen.getByLabelText("Budget").style.width).toBe("103px");
    });

    it("is not drawn twice when the typed text starts with it", async () => {
      const user = userEvent.setup();
      const { container } = render(<Prefixed initial="$60" />);
      await user.click(screen.getByLabelText("Budget"));
      expect(container.querySelector(".blank__prefix")).toBeNull();
    });

    it("hides the placeholder while focused and empty, and brings it back on blur", async () => {
      const user = userEvent.setup();
      render(<Prefixed />);
      const input = screen.getByLabelText("Budget");
      expect(input).toHaveAttribute("placeholder", "any budget");

      await user.click(input);
      expect(input).toHaveAttribute("placeholder", "");

      await user.tab();
      expect(input).toHaveAttribute("placeholder", "any budget");
    });
  });
});
