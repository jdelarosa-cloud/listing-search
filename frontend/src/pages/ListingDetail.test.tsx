import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ListingDetailResponse } from "../api/types";
import { mapEmbedUrl } from "../format";
import { ListingDetail } from "./ListingDetail";

const PHOTO_TOUR = [
  ["exterior", "Exterior"],
  ["living-room", "Living room"],
  ["dining-room", "Dining room"],
  ["kitchen", "Kitchen"],
  ["primary-bedroom", "Primary bedroom"],
  ["bathroom", "Bathroom"],
  ["backyard", "Backyard"],
];
const PHOTOS = PHOTO_TOUR.map(([slug, caption]) => ({ url: `/api/photos/MLS_A-A2-${slug}.jpg`, caption }));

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
  photos: PHOTOS,
  relevanceScore: 0.845,
  scoreBreakdown: { budget: 0.9, recency: 0.7166666666666667 },
  alsoListed: [],
  priceChange: null,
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
  vi.restoreAllMocks(); // the window.scrollTo spy
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

describe("ListingDetail, a home listed on two feeds", () => {
  const A3: ListingDetailResponse = {
    ...A2,
    key: "MLS_A:A3",
    id: "A3",
    address: "789 Pine Rd",
    price: 399000,
    alsoListed: [{ key: "MLS_B:B9", source: "MLS_B", id: "B9", price: 399500, listedDate: "2026-08-25" }],
    priceChange: -500,
  };

  it("shows the sources line and a link to the other record that keeps the query string", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A3)));
    renderDetail("/listing/MLS_A/A3?city=Springfield&targetBudget=500000");

    expect(await screen.findByText("On MLS_A and MLS_B")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "MLS_B · $399,500 · listed Aug 25, 2026" });
    expect(link).toHaveAttribute("href", "/listing/MLS_B/B9?city=Springfield&targetBudget=500000");
  });

  it("marks a price cut like a store deal: the badge and the old price struck through", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A3)));
    renderDetail("/listing/MLS_A/A3");

    expect(await screen.findByText("$500 off")).toHaveClass("deal__pill");
    expect(screen.getByText("Price cut")).toBeInTheDocument();
    expect(screen.getByText("$399,500").tagName).toBe("S");
  });

  it("notes a price rise quietly, with no deal badge", async () => {
    const raised = { ...A3, price: 470000, priceChange: 5000 };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, raised)));
    renderDetail("/listing/MLS_A/A3");

    expect(await screen.findByText("Up $5,000 from $465,000")).toBeInTheDocument();
    expect(screen.queryByText("Price cut")).not.toBeInTheDocument();
  });

  it("on the older record's page shows the newer record and no price line of its own", async () => {
    const older = {
      ...A3,
      key: "MLS_B:B9",
      id: "B9",
      source: "MLS_B",
      price: 399500,
      alsoListed: [{ key: "MLS_A:A3", source: "MLS_A", id: "A3", price: 399000, listedDate: "2026-09-01" }],
      priceChange: null,
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, older)));
    renderDetail("/listing/MLS_B/B9");

    expect(await screen.findByText("On MLS_B and MLS_A")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "MLS_A · $399,000 · listed Sep 1, 2026" })).toHaveAttribute("href", "/listing/MLS_A/A3");
  });

  it("adds nothing for a home on one feed", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));
    renderDetail("/listing/MLS_A/A2");

    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });
    expect(screen.queryByText(/^On MLS/)).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Also listed" })).not.toBeInTheDocument();
  });
});

describe("ListingDetail", () => {
  it("shows the first photo, every field, the description, the score components and a map link", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond(200, A2));
    vi.stubGlobal("fetch", fetchMock);

    const { container } = renderDetail("/listing/MLS_A/A2?city=Springfield&targetBudget=500000");

    expect(await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/listings/MLS_A/A2?targetBudget=500000", expect.anything());

    expect(screen.getByRole("img", { name: "Exterior of 456 Oak Ave, Springfield" })).toHaveAttribute("src", "/api/photos/MLS_A-A2-exterior.jpg");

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

    const why = within(screen.getByRole("region", { name: "Why it fits" }));
    expect(why.getByText("85% fit")).toBeInTheDocument();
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

    const why = within(await screen.findByRole("region", { name: "Why it fits" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/listings/MLS_A/A2", expect.anything());
    expect(why.getByRole("heading", { name: "Budget Not scored" })).toBeInTheDocument();
    expect(why.getByText(/No target budget was set/)).toBeInTheDocument();
    expect(why.getByText(/overall fit is the recency score alone/)).toBeInTheDocument();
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

  it("reads shorthand in the link's budget and requests the plain decimal", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond(200, A2));
    vi.stubGlobal("fetch", fetchMock);

    renderDetail("/listing/MLS_A/A2?targetBudget=60k");

    expect(await screen.findByText("456 Oak Ave")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/listings/MLS_A/A2?targetBudget=60000", expect.anything());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("reads the score breakdown to screen readers, not only on hover", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));

    renderDetail("/listing/MLS_A/A2?targetBudget=500000");

    const why = within(await screen.findByRole("region", { name: "Why it fits" }));
    const badge = why.getByTitle("Fit 0.845: budget 0.900, recency 0.717");
    expect(badge).toHaveTextContent("85% fit. Fit 0.845: budget 0.900, recency 0.717");
  });

  it("renders a repeated photo as separate slides without a duplicate-key warning", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const repeated = { ...A2, photos: [...A2.photos, A2.photos[1]] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, repeated)));

    const { container } = renderDetail("/listing/MLS_A/A2");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });

    expect(container.querySelectorAll("figure.carousel__slide")).toHaveLength(8);
    expect(container.querySelectorAll(".carousel__thumb")).toHaveLength(8);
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

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Budget must be a number, like 450000, $450,000 or 450k.");
    expect(alert).not.toHaveTextContent("targetBudget");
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

    expect(container.querySelector(".carousel .status-ribbon")).toHaveTextContent("Pending");
  });
});

describe("ListingDetail carousel, facts and score display", () => {
  it("starts on the exterior, with its caption and a 1 of 7 counter", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));

    const { container } = renderDetail("/listing/MLS_A/A2?targetBudget=500000");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });

    const region = screen.getByRole("region", { name: "Photos of 456 Oak Ave, Springfield" });
    expect(region).toHaveAttribute("aria-roledescription", "carousel");
    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByText("1 of 7")).toHaveClass("carousel__counter");
    expect(container.querySelector(".carousel__caption")).toHaveTextContent("Exterior");
    expect(container.querySelector("[aria-live]")).toBeEmptyDOMElement();
  });

  it("steps with Next and Previous, wrapping from the first photo to the last", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));
    const user = userEvent.setup();

    const { container } = renderDetail("/listing/MLS_A/A2");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });

    await user.click(screen.getByRole("button", { name: "Next photo" }));
    expect(screen.getByText("2 of 7")).toBeInTheDocument();
    expect(container.querySelector(".carousel__caption")).toHaveTextContent("Living room");

    await user.click(screen.getByRole("button", { name: "Previous photo" }));
    await user.click(screen.getByRole("button", { name: "Previous photo" }));
    expect(screen.getByText("7 of 7")).toBeInTheDocument();
    expect(container.querySelector(".carousel__caption")).toHaveTextContent("Backyard");
  });

  it("moves with ArrowRight, ArrowLeft, End and Home while focus is in the carousel", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));
    const user = userEvent.setup();

    renderDetail("/listing/MLS_A/A2");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });
    const region = screen.getByRole("region", { name: /Photos of/ });

    region.focus();
    await user.keyboard("{ArrowRight}");
    expect(within(region).getByText("2 of 7")).toBeInTheDocument();
    await user.keyboard("{End}");
    expect(within(region).getByText("7 of 7")).toBeInTheDocument();
    await user.keyboard("{ArrowLeft}");
    expect(within(region).getByText("6 of 7")).toBeInTheDocument();
    await user.keyboard("{Home}");
    expect(within(region).getByText("1 of 7")).toBeInTheDocument();
  });

  it("jumps to a thumbnail, marks it current and announces the change", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));
    const user = userEvent.setup();

    const { container } = renderDetail("/listing/MLS_A/A2");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });
    expect(container.querySelectorAll(".carousel__thumb")).toHaveLength(7);
    expect(screen.getByRole("button", { name: "Show photo 1: Exterior" })).toHaveAttribute("aria-current", "true");

    await user.click(screen.getByRole("button", { name: "Show photo 4: Kitchen" }));

    expect(screen.getByRole("button", { name: "Show photo 4: Kitchen" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button", { name: "Show photo 1: Exterior" })).not.toHaveAttribute("aria-current");
    expect(screen.getByText("4 of 7")).toBeInTheDocument();
    expect(container.querySelector("[aria-live='polite']")).toHaveTextContent("Photo 4 of 7: Kitchen");
  });

  it("swipes to the next photo with a left drag on the stage", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));

    const { container } = renderDetail("/listing/MLS_A/A2");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });
    const stage = container.querySelector(".carousel__stage")!;

    fireEvent.pointerDown(stage, { clientX: 300, clientY: 100 });
    fireEvent.pointerUp(stage, { clientX: 220, clientY: 104 });

    expect(screen.getByText("2 of 7")).toBeInTheDocument();
  });

  it("keeps the current thumbnail visible by scrolling the strip only, never the page", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));
    const user = userEvent.setup();
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const scrollTo = vi.spyOn(window, "scrollTo");

    const { container } = renderDetail("/listing/MLS_A/A2");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });
    const strip = container.querySelector<HTMLElement>(".carousel__thumbs")!;
    // The strip sits 16px in from the page edge (a phone gutter); thumbnails are 90px wide, 100px apart.
    const INSET = 16;
    // Instance-level stubs die with the unmounted elements.
    const define = (el: HTMLElement, prop: string, value: unknown) => {
      Object.defineProperty(el, prop, { configurable: true, writable: true, value });
    };
    define(strip, "clientWidth", 343);
    define(strip, "scrollWidth", 3 + 7 * 100); // 703
    strip.getBoundingClientRect = () =>
      ({ left: INSET, right: INSET + 343, top: 0, bottom: 80, width: 343, height: 80, x: INSET, y: 0 }) as DOMRect;
    const rect = (i: number) => {
      const left = INSET + 3 + i * 100 - strip.scrollLeft;
      return { left, right: left + 90, top: 0, bottom: 70, width: 90, height: 70, x: left, y: 0 } as DOMRect;
    };
    container.querySelectorAll<HTMLElement>(".carousel__thumb").forEach((thumb, i) => {
      thumb.getBoundingClientRect = () => rect(i);
    });
    scrollTo.mockClear();
    const next = () => user.click(screen.getByRole("button", { name: "Next photo" }));
    const prev = () => user.click(screen.getByRole("button", { name: "Previous photo" }));

    await next(); // thumb 1 spans 103..193 (+/-4): inside the 343px view
    await next(); // thumb 2 spans 203..293: inside
    expect(strip.scrollLeft).toBe(0);
    await next(); // thumb 3 spans 303..393, right edge with outline 397 > 343: scroll to 54
    expect(strip.scrollLeft).toBe(54);
    await next(); // thumb 4 right edge 493 + 4 - 343 = 154
    expect(strip.scrollLeft).toBe(154);
    await prev(); // thumb 3 is still fully visible: unchanged (then thumb 2 too)
    expect(strip.scrollLeft).toBe(154);
    await prev();
    await prev(); // thumb 1 left edge 103 - 4 = 99 < 154: scroll to 99 (not 115, the inset-polluted value)
    expect(strip.scrollLeft).toBe(99);
    await user.click(screen.getByRole("button", { name: "Show photo 7: Backyard" }));
    expect(strip.scrollLeft).toBe(354); // thumb 6 right edge 697 - 343 (within the 360 max)
    await user.keyboard("{Home}");
    expect(strip.scrollLeft).toBe(0);

    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("exposes only the current slide and loads its neighbours eagerly", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));
    const user = userEvent.setup();

    const { container } = renderDetail("/listing/MLS_A/A2");
    await screen.findByRole("heading", { level: 1, name: "456 Oak Ave" });
    await user.click(screen.getByRole("button", { name: "Next photo" }));

    const slides = Array.from(container.querySelectorAll<HTMLElement>("figure.carousel__slide"));
    expect(slides.map((slide) => slide.getAttribute("aria-hidden"))).toEqual(["true", null, "true", "true", "true", "true", "true"]);
    expect(slides.map((slide) => slide.hasAttribute("inert"))).toEqual([true, false, true, true, true, true, true]);
    expect(slides[1]).toHaveAttribute("aria-label", "2 of 7: Living room");
    expect(slides.map((slide) => slide.querySelector("img")!.getAttribute("loading"))).toEqual(["eager", "eager", "eager", "lazy", "lazy", "lazy", "lazy"]);
    expect(screen.getAllByRole("img", { name: "Living room of 456 Oak Ave, Springfield" })).toHaveLength(1);
  });

  it("shows no arrows, thumbnails or counter for a single photo, but keeps the caption", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, { ...A2, photos: [A2.photos[0]] })));

    const { container } = renderDetail("/listing/MLS_A/A2");
    await screen.findByRole("img", { name: "Exterior of 456 Oak Ave, Springfield" });

    expect(screen.queryByRole("button", { name: /photo/i })).toBeNull();
    expect(container.querySelector(".carousel__thumbs")).toBeNull();
    expect(container.querySelector(".carousel__counter")).toBeNull();
    expect(container.querySelector(".carousel__caption")).toHaveTextContent("Exterior");
  });

  it("leaves out the captions and counter when the listing has no photos", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, { ...A2, photos: [] })));

    const { container } = renderDetail("/listing/MLS_A/A2");
    await screen.findByRole("img", { name: "No photo available for 456 Oak Ave, Springfield" });

    expect(screen.queryByRole("region", { name: /Photos of/ })).toBeNull();
    expect(container.querySelector(".carousel__caption")).toBeNull();
    expect(container.querySelector(".carousel__counter")).toBeNull();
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

    const region = await screen.findByRole("region", { name: "Why it fits" });
    const why = within(region);
    expect(region.querySelector(".fit-badge--large")).toHaveTextContent(/^85% fit/);
    expect(why.getByRole("heading", { name: "Budget 90%" })).toBeInTheDocument();
    expect(why.getByRole("heading", { name: "Recency 72%" })).toBeInTheDocument();
    const bars = Array.from(region.querySelectorAll<HTMLElement>(".score-bar"));
    expect(bars.every((bar) => bar.getAttribute("role") === "presentation")).toBe(true);
    expect(bars.map((bar) => bar.querySelector<HTMLElement>("span")?.style.width)).toEqual(["85%", "90%", "72%"]);
    expect(why.getByTitle("Fit 0.845: budget 0.900, recency 0.717")).toBeInTheDocument();
  });

  it("draws no budget bar when the budget was not scored", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(respond(200, { ...A2, relevanceScore: 0.7166666666666667, scoreBreakdown: { budget: null, recency: 0.7166666666666667 }, targetBudget: null })),
    );

    renderDetail("/listing/MLS_A/A2");

    const region = await screen.findByRole("region", { name: "Why it fits" });
    expect(within(region).getByRole("heading", { name: "Budget Not scored" })).toBeInTheDocument();
    expect(region.querySelectorAll(".why__bar")).toHaveLength(1);
    expect(within(region).getByTitle("Fit 0.717: budget n/a (no target budget), recency 0.717")).toHaveTextContent(
      "72% fit. Fit 0.717: budget n/a (no target budget), recency 0.717",
    );
  });
});

describe("ListingDetail mini fit field", () => {
  it("plots this home against the crosshair inside the zones, above the budget and recency sentences", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, A2)));

    const { container } = renderDetail("/listing/MLS_A/A2?targetBudget=500000");

    const why = within(await screen.findByRole("region", { name: "Why it fits" }));
    const mini = why.getByRole("img", { name: "This home against your $500,000 target: $25,000 over budget, listed 51 days ago." });
    expect(mini.querySelectorAll(".fit-zone")).toHaveLength(3);
    expect(mini.querySelectorAll(".fit-target")).toHaveLength(2);
    expect(mini.querySelectorAll(".fit-dot--over")).toHaveLength(1);
    expect(mini.querySelectorAll("button, a")).toHaveLength(0);
    expect(mini.compareDocumentPosition(why.getByText(/Priced \$25,000/)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const dot = container.querySelector(".fit-dot")!;
    // 525,000 against 500,000 is +5 %: 0.55 of the way across the plot, which spans the 320 px drawing.
    expect(Number(dot.getAttribute("cx"))).toBeCloseTo(0.55 * 320, 6);
    expect(Number(dot.getAttribute("cy"))).toBeCloseTo(24 + (51 / 180) * 156, 6);
  });

  it("shows only the recency position, with no crosshair or zones, when there is no budget", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(respond(200, { ...A2, scoreBreakdown: { budget: null, recency: 0.7166666666666667 }, targetBudget: null })),
    );

    renderDetail("/listing/MLS_A/A2");

    const mini = within(await screen.findByRole("region", { name: "Why it fits" })).getByRole("img", { name: "This home, listed 51 days ago." });
    expect(mini.querySelectorAll(".fit-zone")).toHaveLength(0);
    expect(mini.querySelectorAll(".fit-target")).toHaveLength(0);
    expect(mini.querySelectorAll(".fit-dot")).toHaveLength(1);
    expect(mini).toHaveTextContent("listed today");
    expect(mini).toHaveTextContent("180+ days");
  });

  it("clamps a home far outside the budget tolerance to the edge with an arrow", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(200, { ...A2, price: 900000, scoreBreakdown: { budget: 0, recency: 0.7 } })));

    renderDetail("/listing/MLS_A/A2?targetBudget=500000");

    const mini = within(await screen.findByRole("region", { name: "Why it fits" })).getByRole("img", { name: /\$400,000 over budget/ });
    // The plot spans the drawing's full width (320 px where nothing is laid out), so the right edge is x = 320.
    expect(Number(mini.querySelector(".fit-dot")!.getAttribute("cx"))).toBeCloseTo(320, 6);
    expect(mini).toHaveTextContent("→");
  });
});
