import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ListingDetailResponse } from "../api/types";
import { mapEmbedUrl } from "../format";
import { ListingDetail } from "./ListingDetail";

const A2: ListingDetailResponse = {
  key: "MLS_A:A2",
  id: "A2",
  source: "MLS_A",
  address: "456 Oak Ave",
  city: "Springfield",
  state: "VA",
  zip: "22150",
  price: 525000,
  bedrooms: 3,
  bathrooms: 2,
  sqft: 1450,
  latitude: 38.7791,
  longitude: -77.1901,
  listedDate: "2026-09-02",
  status: "active",
  description: "Updated kitchen, fenced yard, close to schools.",
  photos: [
    { url: "/api/photos/MLS_A-A2-exterior.jpg", caption: "Exterior" },
    { url: "/api/photos/MLS_A-A2-interior.jpg", caption: "Interior" },
  ],
  relevanceScore: 0.845,
  scoreBreakdown: { budget: 0.9, recency: 0.7166666666666667 },
  referenceDate: "2026-10-23",
  targetBudget: 500000,
};

const B8: ListingDetailResponse = { ...A2, key: "MLS_B:B8", id: "B8", source: "MLS_B", address: "789 Elm Court" };

function respond(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function SearchPageProbe() {
  const location = useLocation();
  return <p data-testid="search-page">{`search page ${location.search}`}</p>;
}

/** Stands in for a link to another listing; the detail page itself has none. */
function OpenAnother({ path }: { path: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(path)}>
      Open another listing
    </button>
  );
}

function renderDetail(path: string, anotherPath?: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<SearchPageProbe />} />
        <Route path="/listing/:source/:id" element={<ListingDetail />} />
      </Routes>
      {anotherPath && <OpenAnother path={anotherPath} />}
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ListingDetail", () => {
  it("shows both photos, every field, the description, the score components and a map link", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond(200, A2));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderDetail("/listing/MLS_A/A2?city=Springfield&targetBudget=500000");

    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/listings/MLS_A/A2?targetBudget=500000", expect.anything());

    expect(screen.getByRole("img", { name: "Exterior of 456 Oak Ave, Springfield" })).toHaveAttribute("src", "/api/photos/MLS_A-A2-exterior.jpg");
    expect(screen.getByRole("img", { name: "Interior of 456 Oak Ave, Springfield" })).toHaveAttribute("src", "/api/photos/MLS_A-A2-interior.jpg");

    expect(screen.getByText("$525,000")).toBeInTheDocument();
    expect(screen.getByText("Springfield, VA 22150")).toBeInTheDocument();
    const facts = Object.fromEntries(
      within(container.querySelector("dl")!)
        .getAllByRole("term")
        .map((term) => [term.textContent, term.nextElementSibling?.textContent]),
    );
    expect(facts).toEqual({
      Beds: "3",
      Baths: "2",
      "Sq ft": "1,450",
      "Price / sq ft": "$362",
      Status: "Active",
      Listed: "Sep 2, 2026",
      Listing: "MLS_A · A2",
    });
    expect(screen.getByText("Updated kitchen, fenced yard, close to schools.")).toBeInTheDocument();
    const frame = screen.getByTitle("Map of 456 Oak Ave, Springfield");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame).toHaveAttribute("src", mapEmbedUrl(38.7791, -77.1901));
    expect(frame).toHaveAttribute("loading", "lazy");
    expect(frame).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    expect(screen.getByText("38.7791, -77.1901")).toBeInTheDocument();

    const why = within(screen.getByRole("region", { name: "Why this match" }));
    expect(why.getByText("85% match")).toBeInTheDocument();
    expect(why.getByRole("heading", { name: "Budget 90%" })).toBeInTheDocument();
    expect(why.getByText(/Priced \$25,000 \(5%\) above your \$500,000 target\./)).toBeInTheDocument();
    expect(why.getByRole("heading", { name: "Recency 72%" })).toBeInTheDocument();
    expect(why.getByText(/Listed 51 days ago, on Sep 2, 2026\./)).toBeInTheDocument();
    expect(why.getByText(/Recency is measured from Oct 23, 2026/)).toBeInTheDocument();

    const map = screen.getByRole("link", { name: /Open larger map/ });
    expect(map.getAttribute("href")).toContain("38.7791");
    expect(map.getAttribute("href")).toContain("-77.1901");
    expect(map).toHaveAttribute("target", "_blank");
  });

  it("shimmers behind the map until the iframe has loaded", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));
    renderDetail("/listing/MLS_A/A2");
    const frame = await screen.findByTitle("Map of 456 Oak Ave, Springfield");
    const wrapper = frame.parentElement!;
    expect(wrapper).toHaveClass("shimmer");
    expect(wrapper).not.toHaveClass("location-map__frame--loaded");
    fireEvent.load(frame);
    expect(wrapper).toHaveClass("location-map__frame--loaded");
    expect(wrapper).not.toHaveClass("shimmer");
  });

  it("explains a recency-only score when the search had no target budget", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        respond(200, { ...A2, price: 300000, relevanceScore: 0.7166666666666667, scoreBreakdown: { budget: null, recency: 0.7166666666666667 }, targetBudget: null }),
      );
    vi.stubGlobal("fetch", fetchMock);

    renderDetail("/listing/MLS_A/A2?city=Springfield");

    const why = within(await screen.findByRole("region", { name: "Why this match" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/listings/MLS_A/A2", expect.anything());
    expect(why.getByRole("heading", { name: "Budget Not scored" })).toBeInTheDocument();
    expect(why.getByText(/No target budget was set/)).toBeInTheDocument();
    expect(why.getByText(/overall match is the recency score alone/)).toBeInTheDocument();
  });

  it("says when a home is below the target budget", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, { ...A2, price: 470000, scoreBreakdown: { budget: 0.88, recency: 0.7 } })));

    renderDetail("/listing/MLS_A/A2?targetBudget=500000");

    expect(await screen.findByText(/Priced \$30,000 \(6%\) below your \$500,000 target\./)).toBeInTheDocument();
  });

  it("explains the budget score from the budget the server parsed, not the raw URL text", async () => {
    // "500_000" is not what the UI would send, but whatever the API accepted and echoed back is what it scored on.
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, { ...A2, price: 600000, targetBudget: 600000, scoreBreakdown: { budget: 1, recency: 0.7 } })));

    renderDetail("/listing/MLS_A/A2?targetBudget=%20600000%20");

    expect(await screen.findByText("Priced exactly at your $600,000 target.")).toBeInTheDocument();
  });

  it("reads the score breakdown to screen readers, not only on hover", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));

    renderDetail("/listing/MLS_A/A2?targetBudget=500000");

    const why = within(await screen.findByRole("region", { name: "Why this match" }));
    const badge = why.getByTitle("Match 0.845: budget 0.900, recency 0.717");
    expect(badge).toHaveTextContent("85% match. Match 0.845: budget 0.900, recency 0.717");
  });

  it("renders two side tiles, without a duplicate-key warning, when the manifest repeats a photo", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const repeated = { ...A2, photos: [...A2.photos, A2.photos[1]] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, repeated)));

    const { container } = renderDetail("/listing/MLS_A/A2");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });

    expect(container.querySelectorAll(".gallery__tile--side")).toHaveLength(2);
    expect(screen.getAllByRole("img", { name: "Interior of 456 Oak Ave, Springfield" })).toHaveLength(2);
    const keyWarnings = consoleError.mock.calls.filter((call) => call.some((arg) => typeof arg === "string" && /same key/i.test(arg)));
    expect(keyWarnings).toEqual([]);
    consoleError.mockRestore();
  });

  it("back link returns to the search it was opened from, query string intact", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));

    renderDetail("/listing/MLS_A/A2?city=Springfield&targetBudget=500000&pageSize=5&page=2");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });

    const back = screen.getByRole("link", { name: "Back to results" });
    expect(back).toHaveAttribute("href", "/?city=Springfield&targetBudget=500000&pageSize=5&page=2");

    await user.click(back);
    expect(await screen.findByTestId("search-page")).toHaveTextContent("search page ?city=Springfield&targetBudget=500000&pageSize=5&page=2");
  });

  it("shows a not-found state, with the back link, for an unknown listing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(404, { error: "not_found", message: "Listing MLS_A:nope not found", details: [] })));

    renderDetail("/listing/MLS_A/nope?city=Springfield");

    expect(await screen.findByRole("heading", { level: 1, name: "We couldn’t find that home" })).toBeInTheDocument();
    expect(screen.getByText(/There is no listing MLS_A:nope/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to results" })).toHaveAttribute("href", "/?city=Springfield");
  });

  it("reports a rejected target budget from the link", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(respond(400, { error: "validation_error", details: [{ field: "targetBudget", message: "targetBudget must be a number" }] })),
    );

    renderDetail("/listing/MLS_A/A2?targetBudget=abc");

    expect(await screen.findByRole("alert")).toHaveTextContent("targetBudget must be a number");
  });

  it("shows an actionable message when the API cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    renderDetail("/listing/MLS_A/A2");

    expect(await screen.findByRole("alert")).toHaveTextContent(/backend is running on http:\/\/127\.0\.0\.1:8000/);
  });

  it("ignores a stale response that arrives after moving on to another listing", async () => {
    const user = userEvent.setup();
    const first = deferred<Response>();
    const second = deferred<Response>();
    const fetchMock = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    vi.stubGlobal("fetch", fetchMock);

    renderDetail("/listing/MLS_A/A2?targetBudget=500000", "/listing/MLS_B/B8?targetBudget=500000");
    expect(screen.getByText("Loading listing…")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open another listing" }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe("/api/listings/MLS_B/B8?targetBudget=500000");
    expect((fetchMock.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(true);

    second.resolve(respond(200, B8));
    expect(await screen.findByRole("heading", { level: 1, name: "789 Elm Court" })).toBeInTheDocument();

    // act() returns only once React has drained the (microtask-only) response
    // chain, so the stale listing has had every chance to render by now.
    await act(async () => first.resolve(respond(200, A2)));
    expect(screen.getByRole("heading", { level: 1, name: "789 Elm Court" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1, name: "456 Oak Ave" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("never shows an error for the request it aborted when the target budget changed", async () => {
    const user = userEvent.setup();
    const first = deferred<Response>();
    const second = deferred<Response>();
    const fetchMock = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    vi.stubGlobal("fetch", fetchMock);

    renderDetail("/listing/MLS_A/A2?targetBudget=500000", "/listing/MLS_A/A2?targetBudget=400000");
    await user.click(screen.getByRole("button", { name: "Open another listing" }));
    expect(fetchMock.mock.calls[1][0]).toBe("/api/listings/MLS_A/A2?targetBudget=400000");

    // A real fetch rejects with an AbortError once its signal is aborted.
    await act(async () => first.reject(new DOMException("The operation was aborted.", "AbortError")));
    expect(screen.getByText("Loading listing…")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    second.resolve(respond(200, { ...A2, scoreBreakdown: { budget: 0.7, recency: 0.7166666666666667 } }));
    expect(await screen.findByRole("heading", { name: "Budget 70%" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a placeholder with the address initials when the listing has no photos", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, { ...A2, photos: [] })));

    renderDetail("/listing/MLS_A/A2");

    expect(await screen.findByRole("img", { name: "No photo available for 456 Oak Ave, Springfield" })).toHaveTextContent("OA");
  });

  it("shows a ribbon on the photo of a pending listing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, { ...A2, status: "pending" })));

    const { container } = renderDetail("/listing/MLS_A/A2");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });

    expect(container.querySelector(".gallery .status-ribbon")).toHaveTextContent("Pending");
  });
});

describe("ListingDetail gallery, facts and score display", () => {
  it("captions each photo and counts it against the total", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));

    const { container } = renderDetail("/listing/MLS_A/A2?targetBudget=500000");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });

    const [exterior, interior] = Array.from(container.querySelectorAll("figure.gallery__tile"), (figure) => within(figure as HTMLElement));
    expect(exterior.getByRole("img", { name: "Exterior of 456 Oak Ave, Springfield" })).toBeInTheDocument();
    expect(exterior.getByText("Exterior").tagName).toBe("FIGCAPTION");
    expect(exterior.getByText("1 of 2")).toHaveClass("gallery__counter");
    expect(interior.getByRole("img", { name: "Interior of 456 Oak Ave, Springfield" })).toBeInTheDocument();
    expect(interior.getByText("Interior").tagName).toBe("FIGCAPTION");
    expect(interior.getByText("2 of 2")).toHaveClass("gallery__counter");
  });

  it("leaves out the captions and counter when the listing has no photos", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, { ...A2, photos: [] })));

    const { container } = renderDetail("/listing/MLS_A/A2");
    await screen.findByRole("img", { name: "No photo available for 456 Oak Ave, Springfield" });

    expect(container.querySelector(".gallery figcaption")).toBeNull();
    expect(container.querySelector(".gallery__counter")).toBeNull();
  });

  it("puts the price per square foot right after the size, and leaves it out when the size is unknown", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(respond(200, A2)).mockResolvedValueOnce(respond(200, { ...B8, sqft: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    const { container } = renderDetail("/listing/MLS_A/A2", "/listing/MLS_B/B8");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });
    const terms = () => Array.from(container.querySelectorAll("dl dt")).map((term) => term.textContent);
    expect(terms()).toEqual(["Beds", "Baths", "Sq ft", "Price / sq ft", "Status", "Listed", "Listing"]);

    await user.click(screen.getByRole("button", { name: "Open another listing" }));
    await screen.findByRole("heading", { level: 1, name: "789 Elm Court" });
    expect(terms()).toEqual(["Beds", "Baths", "Sq ft", "Status", "Listed", "Listing"]);
  });

  it("shows the overall match and each component as a percent with its own bar", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));

    renderDetail("/listing/MLS_A/A2?targetBudget=500000");

    const region = await screen.findByRole("region", { name: "Why this match" });
    const why = within(region);
    expect(region.querySelector(".match-badge--large")).toHaveTextContent(/^85% match/);
    expect(why.getByRole("heading", { name: "Budget 90%" })).toBeInTheDocument();
    expect(why.getByRole("heading", { name: "Recency 72%" })).toBeInTheDocument();
    const bars = Array.from(region.querySelectorAll<HTMLElement>(".score-bar"));
    expect(bars.every((bar) => bar.getAttribute("role") === "presentation")).toBe(true);
    expect(bars.map((bar) => bar.querySelector<HTMLElement>("span")?.style.width)).toEqual(["85%", "90%", "72%"]);
    expect(why.getByTitle("Match 0.845: budget 0.900, recency 0.717")).toBeInTheDocument();
  });

  it("draws no budget bar when the budget was not scored", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(respond(200, { ...A2, relevanceScore: 0.7166666666666667, scoreBreakdown: { budget: null, recency: 0.7166666666666667 }, targetBudget: null })),
    );

    renderDetail("/listing/MLS_A/A2");

    const region = await screen.findByRole("region", { name: "Why this match" });
    expect(within(region).getByRole("heading", { name: "Budget Not scored" })).toBeInTheDocument();
    expect(region.querySelectorAll(".why__bar")).toHaveLength(1);
    expect(within(region).getByTitle("Match 0.717: budget n/a (no target budget), recency 0.717")).toHaveTextContent(
      "72% match. Match 0.717: budget n/a (no target budget), recency 0.717",
    );
  });
});
