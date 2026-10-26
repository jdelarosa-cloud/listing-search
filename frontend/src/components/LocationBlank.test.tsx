import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlaceSuggestion, SearchFormValues } from "../api/types";
import { SearchSentence } from "./SearchSentence";

const EMPTY: SearchFormValues = { minPrice: "", maxPrice: "", minBedrooms: "", location: "", keyword: "", targetBudget: "", pageSize: "12" };

const RESTON: PlaceSuggestion = { label: "Reston, VA", value: "Reston, VA", kind: "city", count: 2 };
const VIENNA: PlaceSuggestion = { label: "Vienna, VA", value: "Vienna, VA", kind: "city", count: 1 };
const ZIP: PlaceSuggestion = { label: "22180", value: "22180", kind: "zip", detail: "Vienna, VA", count: 3 };

function Harness({ onSubmit = () => {}, initial = "" }: { onSubmit?: () => void; initial?: string }) {
  const [values, setValues] = useState({ ...EMPTY, location: initial });
  return <SearchSentence values={values} errors={{}} errorsId="errors" onChange={setValues} onSubmit={onSubmit} onReset={() => {}} onClear={() => {}} />;
}

function respond(items: PlaceSuggestion[]) {
  return new Response(JSON.stringify({ items }), { status: 200, headers: { "Content-Type": "application/json" } });
}

/** A fetch stand-in for /api/places that answers with `answer(q)`. */
function stubPlaces(answer: (q: string) => PlaceSuggestion[] | Promise<Response> | Response) {
  const fetchMock = vi.fn((url: string) => {
    const q = new URL(url, "http://localhost").searchParams.get("q") ?? "";
    const result = answer(q);
    return Promise.resolve(Array.isArray(result) ? respond(result) : result);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const requestedQueries = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.map(([url]) => new URL(String(url), "http://localhost").searchParams.get("q"));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Location combobox", () => {
  it("follows the combobox pattern: role, autocomplete, expanded state, listbox of options", async () => {
    stubPlaces(() => [RESTON, ZIP]);
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole("combobox", { name: "Location" });
    expect(input).toHaveAttribute("aria-autocomplete", "list");
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    await user.type(input, "res");
    const listbox = await screen.findByRole("listbox");
    expect(input).toHaveAttribute("aria-expanded", "true");
    expect(input).toHaveAttribute("aria-controls", listbox.id);
    expect(screen.getAllByRole("option")).toHaveLength(2);
  });

  it("shows each option's label, detail and home count", async () => {
    stubPlaces(() => [RESTON, ZIP]);
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByRole("combobox", { name: "Location" }), "2");
    const [first, second] = await screen.findAllByRole("option");
    expect(first).toHaveTextContent("Reston, VA");
    expect(first).toHaveTextContent("2 homes");
    expect(second).toHaveTextContent("22180");
    expect(second).toHaveTextContent("Vienna, VA");
    expect(second).toHaveTextContent("3 homes");
  });

  it("asks once, 150 ms after the last keystroke, with only the place being typed", async () => {
    const fetchMock = stubPlaces(() => [VIENNA]);
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByRole("combobox", { name: "Location" }), "Reston or Vi");
    expect(fetchMock).not.toHaveBeenCalled();
    await screen.findByRole("listbox");
    expect(requestedQueries(fetchMock)).toEqual(["Vi"]);
    expect(String(fetchMock.mock.calls[0][0])).toContain("limit=8");
  });

  it.each(["Reston ; Vi", "Reston | Vi", "Reston OR Vi"])("sends the text after the last separator in %j", async (typed) => {
    const fetchMock = stubPlaces(() => [VIENNA]);
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByRole("combobox", { name: "Location" }), typed);
    await screen.findByRole("listbox");
    expect(requestedQueries(fetchMock)).toEqual(["Vi"]);
  });

  it("does not ask for an empty place or when the blank is not focused", async () => {
    const fetchMock = stubPlaces(() => [RESTON]);
    const user = userEvent.setup();
    render(<Harness initial="Reston" />);
    await user.click(screen.getByRole("combobox", { name: "Location" }));
    await user.type(screen.getByRole("combobox", { name: "Location" }), " or ");
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(requestedQueries(fetchMock)).not.toContain("");
    await user.tab();
    fetchMock.mockClear();
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("aborts the request in flight when the text changes, and ignores a late answer for the old text", async () => {
    const resolvers = new Map<string, (response: Response) => void>();
    const signals = new Map<string, AbortSignal>();
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      const q = new URL(url, "http://localhost").searchParams.get("q") ?? "";
      signals.set(q, init!.signal!);
      return new Promise<Response>((resolve) => resolvers.set(q, resolve));
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole("combobox", { name: "Location" });

    await user.type(input, "R");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await user.type(input, "e");
    expect(signals.get("R")!.aborted).toBe(true);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    await act(async () => resolvers.get("R")!(respond([VIENNA])));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await act(async () => resolvers.get("Re")!(respond([RESTON])));
    expect(await screen.findByRole("option", { name: /Reston, VA/ })).toBeInTheDocument();
  });

  it("fails quietly: no list and no alert when the request fails or the body is malformed", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole("combobox", { name: "Location" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await user.type(input, "r");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>", { status: 502 })));
    await user.type(input, "e");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond([{ nope: 1 } as unknown as PlaceSuggestion])));
    await user.type(input, "s");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  describe("keyboard", () => {
    async function openList(onSubmit = vi.fn(), initial = "") {
      stubPlaces(() => [RESTON, VIENNA, ZIP]);
      const user = userEvent.setup();
      render(<Harness onSubmit={onSubmit} initial={initial} />);
      const input = screen.getByRole("combobox", { name: "Location" });
      await user.type(input, "v");
      await screen.findByRole("listbox");
      return { user, input, onSubmit };
    }
    const activeName = (input: HTMLElement) => {
      const id = input.getAttribute("aria-activedescendant");
      return id ? document.getElementById(id)?.textContent : null;
    };

    it("ArrowDown and ArrowUp move the highlight and wrap", async () => {
      const { user, input } = await openList();
      expect(input).not.toHaveAttribute("aria-activedescendant");
      await user.keyboard("{ArrowDown}");
      expect(activeName(input)).toContain("Reston, VA");
      await user.keyboard("{ArrowDown}{ArrowDown}");
      expect(activeName(input)).toContain("22180");
      await user.keyboard("{ArrowDown}");
      expect(activeName(input)).toContain("Reston, VA");
      await user.keyboard("{ArrowUp}");
      expect(activeName(input)).toContain("22180");
      expect(screen.getAllByRole("option", { selected: true })).toHaveLength(1);
    });

    it("ArrowUp from nothing highlighted goes to the last option", async () => {
      const { user, input } = await openList();
      await user.keyboard("{ArrowUp}");
      expect(activeName(input)).toContain("22180");
    });

    it("Enter picks the highlighted option and does not submit", async () => {
      const { user, input, onSubmit } = await openList();
      await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
      expect(input).toHaveValue("Vienna, VA");
      expect(onSubmit).not.toHaveBeenCalled();
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      expect(input).toHaveFocus();
    });

    it("Enter with nothing highlighted submits the search", async () => {
      const { user, onSubmit } = await openList();
      await user.keyboard("{Enter}");
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    it("Escape closes the list and keeps the text; typing opens it again", async () => {
      const { user, input } = await openList();
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      expect(input).toHaveAttribute("aria-expanded", "false");
      expect(input).toHaveValue("v");
      await user.type(input, "i");
      expect(await screen.findByRole("listbox")).toBeInTheDocument();
    });

    it("Tab moves on without picking", async () => {
      const { user, input } = await openList();
      await user.keyboard("{ArrowDown}");
      await user.tab();
      expect(input).toHaveValue("v");
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });

    it("does not change the highlight keys' meaning while the list is closed", async () => {
      stubPlaces(() => []);
      const user = userEvent.setup();
      const onSubmit = vi.fn();
      render(<Harness onSubmit={onSubmit} />);
      const input = screen.getByRole("combobox", { name: "Location" });
      await user.type(input, "zzz");
      await user.keyboard("{ArrowDown}{Enter}");
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
  });

  describe("picking", () => {
    it("replaces only the place being typed and keeps focus in the blank", async () => {
      stubPlaces(() => [VIENNA]);
      const user = userEvent.setup();
      const onSubmit = vi.fn();
      render(<Harness onSubmit={onSubmit} />);
      const input = screen.getByRole("combobox", { name: "Location" });
      await user.type(input, "Reston or Vi");
      await user.click(await screen.findByRole("option", { name: /Vienna, VA/ }));
      expect(input).toHaveValue("Reston or Vienna, VA");
      expect(input).toHaveFocus();
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it.each([
      ["Reston ; Vi", "Reston ; Vienna, VA"],
      ["Reston|Vi", "Reston|Vienna, VA"],
      ["Vi", "Vienna, VA"],
    ])("keeps the earlier places of %j", async (typed, expected) => {
      stubPlaces(() => [VIENNA]);
      const user = userEvent.setup();
      render(<Harness />);
      const input = screen.getByRole("combobox", { name: "Location" });
      await user.type(input, typed);
      await user.click(await screen.findByRole("option"));
      expect(input).toHaveValue(expected);
    });

    it("does not ask again after a pick, until the user types", async () => {
      const fetchMock = stubPlaces(() => [VIENNA]);
      const user = userEvent.setup();
      render(<Harness />);
      const input = screen.getByRole("combobox", { name: "Location" });
      await user.type(input, "Vi");
      await user.click(await screen.findByRole("option"));
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });

    it("cancels pointerdown and mousedown on the list so a tap never blurs the input", async () => {
      stubPlaces(() => [VIENNA]);
      const user = userEvent.setup();
      render(<Harness />);
      await user.type(screen.getByRole("combobox", { name: "Location" }), "Vi");
      const listbox = await screen.findByRole("listbox");
      expect(fireEvent.pointerDown(listbox)).toBe(false);
      expect(fireEvent.mouseDown(listbox)).toBe(false);
      expect(screen.getByRole("combobox", { name: "Location" })).toHaveFocus();
    });
  });

  describe("highlight stays visible", () => {
    it("scrolls the highlighted option into view as the arrow keys move it", async () => {
      const scrollIntoView = vi.fn();
      Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
      try {
        stubPlaces(() => [RESTON, VIENNA, ZIP]);
        const user = userEvent.setup();
        render(<Harness />);
        await user.type(screen.getByRole("combobox", { name: "Location" }), "r");
        await screen.findByRole("listbox");
        await user.keyboard("{ArrowDown}{ArrowDown}");
        const options = screen.getAllByRole("option");
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
        const last = scrollIntoView.mock.contexts.at(-1) as HTMLElement;
        expect(last).toBe(options[1]);
        await user.keyboard("{ArrowUp}");
        expect(scrollIntoView.mock.contexts.at(-1)).toBe(options[0]);
      } finally {
        Reflect.deleteProperty(Element.prototype, "scrollIntoView");
      }
    });

    it("works where scrollIntoView does not exist", async () => {
      stubPlaces(() => [RESTON, VIENNA]);
      const user = userEvent.setup();
      render(<Harness />);
      await user.type(screen.getByRole("combobox", { name: "Location" }), "r");
      await screen.findByRole("listbox");
      await user.keyboard("{ArrowDown}");
      expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    });
  });

  describe("placement", () => {
    type Box = { left: number; right: number; top: number; bottom: number };

    function stubLayout(blank: Box, listWidth: number, listHeight: number, viewport: number, innerHeight = 800, actionsTop = 2_000) {
      Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: viewport });
      vi.stubGlobal("innerHeight", innerHeight);
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains("blank")) return { ...blank, width: blank.right - blank.left, height: blank.bottom - blank.top, x: blank.left, y: blank.top, toJSON() {} };
        if (this.classList.contains("blank__listbox")) return { left: 0, right: listWidth, top: 0, bottom: listHeight, width: listWidth, height: listHeight, x: 0, y: 0, toJSON() {} };
        if (this.classList.contains("sentence-actions")) return { left: 0, right: 300, top: actionsTop, bottom: actionsTop + 44, width: 300, height: 44, x: 0, y: actionsTop, toJSON() {} };
        return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} };
      });
    }

    async function open() {
      stubPlaces(() => [RESTON, VIENNA]);
      const user = userEvent.setup();
      render(<Harness />);
      await user.type(screen.getByRole("combobox", { name: "Location" }), "r");
      return screen.findByRole("listbox");
    }

    afterEach(() => {
      Reflect.deleteProperty(document.documentElement, "clientWidth");
    });

    it("opens below, left-aligned, when it fits", async () => {
      stubLayout({ left: 20, right: 120, top: 10, bottom: 40 }, 288, 100, 500);
      const listbox = await open();
      expect(listbox).not.toHaveClass("blank__listbox--right");
      expect(listbox.style.left).toBe("");
      expect(listbox).toHaveAttribute("data-side", "below");
    });

    it("right-aligns when left-aligned would pass the viewport edge", async () => {
      stubLayout({ left: 300, right: 400, top: 10, bottom: 40 }, 288, 100, 420);
      expect(await open()).toHaveClass("blank__listbox--right");
    });

    it("pins to the viewport margin when neither side fits", async () => {
      stubLayout({ left: 30, right: 100, top: 10, bottom: 40 }, 300, 100, 320);
      expect((await open()).style.left).toBe("-22px");
    });

    it("opens below even with the action row right under it (only the k / m tray avoids it)", async () => {
      stubLayout({ left: 20, right: 120, top: 10, bottom: 40 }, 288, 100, 500, 800, 120);
      expect(await open()).toHaveAttribute("data-side", "below");
    });

    it("opens above when it does not fit below but does fit above", async () => {
      stubLayout({ left: 20, right: 120, top: 400, bottom: 430 }, 288, 100, 500, 500);
      expect(await open()).toHaveAttribute("data-side", "above");
    });

    it("opens on the side with more room when it fits neither, and caps its height to that room", async () => {
      stubLayout({ left: 20, right: 120, top: 100, bottom: 130 }, 288, 600, 500, 300);
      const below = await open();
      expect(below).toHaveAttribute("data-side", "below");
      expect(below.style.maxHeight).toBe("156px"); // 300 - 130 - 6 gap - 8 margin
    });

    it("caps to the room above, and never above the 20rem ceiling", async () => {
      stubLayout({ left: 20, right: 120, top: 400, bottom: 430 }, 288, 600, 500, 500);
      const above = await open();
      expect(above).toHaveAttribute("data-side", "above");
      expect(above.style.maxHeight).toBe("320px"); // room above is 386
    });

    it("caps a list that fits below to its room too, and keeps a pinned left offset", async () => {
      stubLayout({ left: 30, right: 100, top: 10, bottom: 40 }, 300, 100, 320, 120);
      const listbox = await open();
      expect(listbox.style.maxHeight).toBe("66px"); // 120 - 40 - 6 - 8, taller list opens on the roomier side
      expect(listbox.style.left).toBe("-22px");
    });

    it("never runs off the top of the page: with four-plus options the list stays inside the viewport", async () => {
      stubLayout({ left: 20, right: 120, top: 150, bottom: 180 }, 288, 400, 500, 300);
      const listbox = await open();
      const side = listbox.getAttribute("data-side");
      const room = side === "below" ? 300 - 180 - 14 : 150 - 14;
      expect(parseInt(listbox.style.maxHeight, 10)).toBeLessThanOrEqual(room);
    });

    it("opens above when below would pass the visual viewport", async () => {
      stubLayout({ left: 20, right: 120, top: 400, bottom: 430 }, 288, 100, 500, 500);
      expect(await open()).toHaveAttribute("data-side", "above");
    });
  });
});
