# UI design

[Back to the README](../README.md)

The identity is deliberately plain paper and ink, with one hot signal colour: restraint and
exact spacing rather than effects. The working name is **fitfield** (it appears only in the
header, the page title and the README); the score is called **"fit"** everywhere in the UI
("84% fit"), while the API keeps `relevanceScore`.

- **Errors in the page's words**: a rejected search names the blanks as the page does ("Budget",
  "Min price", "Max price", "Per page"), never the API's parameter names (`targetBudget`), and a money
  blank that is not a number is told what is accepted ("like 450000, $450,000 or 450k"). The API's own
  messages are unchanged.
- **Palette** (CSS variables at the top of `styles.css`; no other colours, no gradients, no
  shadows): paper `#F2F2EE` page, surface `#FFFFFF` for hovered rows and panels, ink `#14161A`
  for text, borders and primary buttons, ink-muted `#5A5C61` for secondary text, hairline
  `#D6D6CF` for dividers and photo placeholders, **signal** `#FF5A36` and **cobalt** `#2D5BFF`
  for fills and large marks only, and their `-ink` variants (`#C2330F`, `#2347E0`) for text:
  signal-ink marks "over budget" and validation errors, cobalt-ink marks "under budget" and
  the sentence's filled blanks. Measured contrast (WCAG relative luminance): ink on paper
  16.1:1, ink on surface 18.1:1, muted on paper 6.0:1 / on surface 6.7:1, signal-ink on paper
  5.0:1 / on surface 5.6:1, cobalt-ink on paper 6.1:1 / on surface 6.9:1, paper on ink
  16.1:1; every text pairing is at least 4.5:1. Ink on signal (hovered primary button) is
  5.8:1.
- **Type**: Instrument Serif (regular and italic) for the search sentence, row addresses,
  rank numbers, page titles and addresses; Geist (400, 500) for UI text, buttons and prices;
  Geist Mono (400, 500) for data: fit percentages, facts, reasons, counters, the footer. All
  three load from Google Fonts in `index.html`, with system serif / sans / monospace
  fallbacks.
- **Shape**: drawn, not floating. 1 px ink or hairline borders instead of shadows, a 6 px
  radius on rows, photos and panels, pills for buttons and small controls. Focus ring on
  every interactive element: 2 px ink outline with a 2 px offset (inside the button instead,
  on the buttons that sit over photos).
- **Location blank**: the first blank is a free-text Location (`location` in the URL and the request;
  an old `city=` link is read into it, and only `location` is written). It is a WAI-ARIA
  combobox (`role="combobox"`, `aria-autocomplete="list"`, `aria-expanded`, `aria-controls`,
  `aria-activedescendant`, a `role="listbox"` of `role="option"`). While focused, 150 ms after
  typing stops it asks `/api/places` for the place being typed (the text after the last `or`,
  `;` or `|`, Oregon's `OR` aside), aborting any request in flight and ignoring stale answers; a failed request shows
  nothing. Each option shows the label, its detail in muted mono and "N homes". ArrowDown / ArrowUp
  move the highlight (wrapping), Enter picks the highlighted option (and does not submit; with
  none highlighted it submits), Escape closes the list, Tab moves on without picking; a tap
  picks without blurring the input. Picking replaces only the place being typed, keeps focus,
  and does not search by itself. The list floats under the blank with the same horizontal placement logic
  as the k / m tray (`useFloatingPlacement`): left or right aligned inside the viewport, the
  list opens below by default (it may cover "Find homes"; Escape closes it), above only when it
  does not fit below within the visual viewport but fits above, else on the roomier side, and its
  max height is capped to the room on that side (at most 20rem) so it scrolls instead of leaving
  the viewport. The highlighted option is scrolled into view. Only the k / m tray avoids the
  action row. At most 8 options.
- **Search sentence**: the search is a sentence with editable blanks: "Show me homes in
  [anywhere] around [any budget] with [any]+ bedrooms. *Priced from* [no minimum] *to* [no
  maximum], *mentioning* [anything]." Each blank is a real `<input>`, an underlined italic word
  (cobalt-ink when filled, muted placeholder when empty) that **sizes itself to its
  content**: a hidden mirror span with the same font measures the text and sets the input's
  width (`AutoSizeInput`), re-measured when fonts finish loading and when the font size
  changes at a breakpoint; `field-sizing` is not used because Firefox and Safari lack it.
  Accessible names stay the plain labels (`Location`, `Target budget (USD)`, ...) via
  `aria-label`. Money blanks show "$500,000" while not focused (an overlay; the input keeps
  the typed `500000`). Money blanks open the phone's number pad (`inputmode="decimal"`); while one has focus a static, `aria-hidden` "$" is drawn before the digits (not part of the value) and a small tray under it offers **k** and **m** buttons ("Thousands (k)" / "Millions (m)", `aria-pressed`) that set, switch or remove the suffix without taking focus from the input, so the pad stays up ("60" + k searches for 60000); the tray opens above the blank instead when below would cover the search button or the keyboard. A filled blank has a small `x` button, `Remove filter: <label>`, that
  clears it and searches again from page 1; these replace the old chips. Enter in any blank
  or "Find homes" submits; "Clear" resets everything and starts over: no filters, the default page
  size and sort, and no explicit `view`, so it lands on `/` and the List. A blank the API rejects gets
  `aria-invalid` and a wavy signal-ink underline, and the messages are listed under the
  sentence in a `role="alert"` box that also says the rows below are from the previous
  search.
- **Results as cards or rows**: List mode has a **Grid | Rows** switch in the toolbar under the
  results title (a smaller segmented control like Map | List; the choice is `layout=rows` in the URL, Grid is the
  default and unwritten, and switching it is a re-view: the typed form and page stay and no
  request is made, nor when browser Back / Forward steps across a switch). The **grid** shows three columns from 1024 px, two from 640 px, one below
  (16 px gaps, 20 from 1024 px): each card has a 4:3 photo with the card carousel, the rank
  ("01"; page 2 of 12 starts at "13") in Instrument Serif on a small paper pill top-left and
  the Pending / Sold pill top-right, then the address in serif 20 px with the stretched link,
  the place in muted Geist, price and "84% fit" with its bar on one line, facts in mono ("3
  bd · 2 ba · 1,450 sq ft · $362/sq ft") and a one-line reason ("$25k over · listed 53 days
  ago": signal-ink when over budget, cobalt-ink when under, ink when exact or without a
  budget; "listed today" for 0 days). Cards are white with a 1 px hairline border, a 6 px
  radius and no shadow; hover turns the border ink. **Rows** are compact: rank, a 96 x 72
  static thumbnail (a link, no carousel), address with the place inline, facts, price, fit and
  reason on one line from 1024 px (about 84 px a row, so about nine homes under the results
  header on a 900 px screen), the reason under the facts from 768 px, and two stacked lines
  below that. Hairlines separate rows, an ink rule sits above the first and a hovered row turns
  surface white. Days are counted from the response's `referenceDate`. Per page offers 6 / 12
  / 24 / 48 (default 12, so the 3- and 2-column grids fill evenly; the API's own default stays
  10 and the page sends its size explicitly).
- **Default view**: every search opens in the List (the grid), budget or not. `view=map` is
  written to the URL only when the Map is chosen, and it survives later searches: the
  sentence's `x` and the empty state's Clear location / Widen price range / Clear keyword keep it;
  **Clear** and the empty state's **Reset all filters** start over, so they drop it and the new
  search opens in the List. The view on screen is always the URL's: the Map | List toggle takes
  effect at once, and so does browser Back / Forward onto a search with a different `view`; a
  listing's page and browser Back return to the view that was on screen, because it is in the
  URL they return to. `view=field` from an old link is read as no view (the List). The Map |
  List toggle is always shown, and switching is a re-view: same filters, the URL's List paging,
  the typed form untouched.
- **The Map** (`view=map`): every home the response holds, plotted on a real, pannable
  OpenStreetMap map (Leaflet, in `HomesMap.tsx`, the one module that imports it), beside a
  panel listing the same homes.
  - **Markers** are circles: signal fill with an ink hairline; the selected home is ink, larger
    and drawn on top. Hovering shows its rank and address ("01 · 456 Oak Ave"); clicking selects
    it and opens a popup with the address, place, price, fit and (once located) the distance,
    and an **Open home →** link to the listing. Leaflet's default marker icon is never used (its
    PNGs do not survive Vite's bundling), so there are no image markers at all.
  - The map **fits** all the homes (and the user, once located) with padding when it first
    draws and whenever the set of homes or the user's position changes, never on a selection, so
    picking a home keeps the user's own pan and zoom; a selection pans only when its marker is
    outside the view. The map container is focusable and keeps Leaflet's own keyboard panning
    and zooming; tiles carry the "© OpenStreetMap contributors" attribution. If Leaflet cannot
    draw, a hairline box says "Map could not be drawn" and the panel still works.
  - The **panel** starts with "Use my location", then "By fit" (or "Nearest first") over the
    homes as dense rows: rank, a small thumbnail, address and place, price, the fit badge and,
    once located, "3.2 mi". Each row is a button that selects its home on the map and opens
    it in place into a **mini view**, one at a time (`aria-expanded` / `aria-controls`): the
    photo carousel, the facts line, the fit badge and reason line, Status / Listed (and "From
    you" once located), a three-line description and an **Open home →** pill to the listing with
    the search kept. Clicking the open row's header again, or Escape inside it (focus returns to
    the header), closes it and clears the selection, which also closes the marker's popup.
    Selecting a marker opens its row; the opened row scrolls into view (instantly under
    `prefers-reduced-motion`). A closed row keeps its own small **Open home →** link, so the
    keyboard path to a listing never needs the map.
  - **Use my location** asks the browser only when clicked, for a coarse fix (no high accuracy,
    up to a minute old, 10 s timeout). While it waits the line reads "Finding you…" and the
    button stays enabled: some browsers never answer a dismissed permission prompt (the timeout
    only starts once access is granted), so another click asks again, and only the latest
    click's answer counts (none after Forget). Located, a cobalt **You are here** dot (its ring
    pulses, and holds still under reduced motion) joins the map, the map refits to include it,
    every row and popup shows the straight-line distance in miles (one decimal; under a tenth
    of a mile reads "0.1 mi"), the rows reorder nearest first and "Distances from your
    location" shows with a **Forget** button that undoes all of it. Declined reads "Location
    access was declined. Allow it in the browser to see distances."; a timeout or no fix reads
    "Your browser could not find your location.", which is also shown, with the button
    disabled, when the browser has no geolocation or the page is not a secure context. The map
    stays usable in every state. The position lives only in the search page's React state (see
    [DECISIONS.md](DECISIONS.md)).
  - The Map requests `page=1&pageSize=100` (the API's cap), ranked by fit, in one call; the URL
    keeps the List's `page` and `pageSize`, so switching back restores them, and over 100
    matches the header says "Showing the top 100 of N homes". The Map needs no budget: without
    one each home's fit is the API's recency-only score. If the Map's request fails right after
    a switch from the List, it plots the List page kept from the previous search and the header
    says how many and which ("Showing the 2 homes from your previous search, ranked 7–8 of 8");
    while its own request is still loading, nothing is plotted.
  - **Layout**: from 768 px the map is on the left (about 60 %) and the panel on the right,
    together `min(70vh, 760px)` tall, the panel scrolling on its own; on a phone the map is on
    top (55vh, at least 320 px) and the panel below it.
- **Mini fit field** (the detail page's "Why it fits"): this home plotted by price against the
  budget and by days listed, on a drawing whose geometry **is** the scoring model in
  `backend/app/scoring.py`, so the picture cannot disagree with the numbers:
  - **x** is price relative to the target budget, Δ = (price − budget) / budget, from −50 % to
    +50 % (the budget tolerance; beyond it the budget score is 0, so such a home sits on the
    edge with an outward arrow). The centre line is your budget.
  - **y** is days since listed, 0 at the top to 180 at the bottom (the recency window; older
    homes sit on the bottom edge). Days come from the response's `referenceDate`.
  - The **crosshair** is the target, (0, 0): priced at the budget, listed today.
  - **Fit zones** are the dashed contours where fit = 80 %, 60 % and 40 %. Since
    fit = 0.7·max(0, 1 − |Δ|/0.5) + 0.3·max(0, 1 − days/180) = 1 − 1.4·|Δ| − days/600 inside the
    window, the contour for fit *c* is the V `days = 600·(1 − c) − 840·|Δ|`, clipped to the
    plot (80 %: apex at 120 days, reaching the top at |Δ| = 14.3 %). A home inside a zone has
    at least that fit.
  - Without a budget only its age is drawn. Text pairings on the white plot, measured:
    ink-muted 6.7:1, cobalt-ink 6.9:1, signal-ink 5.6:1.
- **Results header, paging and footer**: the header is two rows. The first is "2 homes fit ·
  sorted by fit" (or "No homes fit these filters") with the range and page in small mono, and
  the Map | List toggle at the right; the Map keeps to that one row. In List a second row, under a hairline, holds the
  smaller Grid | Rows toggle on the left and the Sort and Per page selects (small mono labels,
  each select as wide as its chosen option) on the right. **Previous / Next** sit centred under
  the results, with arrows, only when there is more than one page; paging scrolls back to the
  top of the results, and a button with nowhere to go is a light outline rather than a filled
  pill. The footer reads "Listings from MLS_A and MLS_B · fit
  measured from Oct 25, 2026 (today, UTC)"; the date part appears once a response has.
- **Detail page**: "Back to your 2 homes" (or "Back to results" when the search on screen is
  not the one the link goes back to), the address as a large serif title, price in Geist, a
  mono facts strip with hairline cells, the photo carousel and map in hairline frames, and a
  "Why it fits" panel with the same fit badge and budget / recency bars.
- **Privacy note**: every page loads its fonts from fonts.googleapis.com, which sees the
  visitor's IP address and, through the stylesheet request, the page origin. Opening a
  listing also makes the browser fetch the map from openstreetmap.org, which sees the IP
  address and the listing's coordinates (they are in the embed URL) but no referrer
  (`referrerpolicy="no-referrer"`). Offline, or if openstreetmap.org is unreachable, the
  frame shows the browser's own error page instead of a map; the coordinates and the "Open
  larger map" link under it are plain text and always remain. The search page's Map fetches
  its tiles from tile.openstreetmap.org, which sees the IP address, the page's origin and which
  tiles were drawn, so the area being looked at. Once the user asks to be located the map
  refits to include them, so the tiles it then fetches show that server roughly which area
  they are in; the position itself is never sent anywhere.
- **Location map**: the detail page embeds OpenStreetMap's own embed page in a sandboxed,
  lazy-loaded `<iframe>` (street-level bounding box, marker on the listing; drag to pan,
  scroll or buttons to zoom). No library or API key on this page, and no tile-usage policy of
  our own to honour (the search page's Map is the one place Leaflet is used). The frame
  shimmers until the iframe loads, then fades in.
- **Photo carousels**: the detail page shows one large 4:3 (3:2 from 768 px) stage that slides
  between the listing's seven photos, with 44 px paper-filled arrows, a mono caption and
  "3 of 7" pill, a thumbnail strip that scrolls inside itself, ArrowLeft / ArrowRight / Home /
  End on the focused carousel, swipe, and a polite live announcement; the current photo and
  its neighbours load eagerly and slides beyond them are marked lazy, but the thumbnail strip
  uses the same full-size images, so the detail page fetches all seven photos (about 1.4 MB
  for A2) while each card fetches one. Result cards render only the current photo (so a page of
  12 cards requests 12 images; compact rows load one static thumbnail each), with 32 px arrows that appear on hover or focus (always
  visible on touch screens), seven dots and swipe. The card is an `<article>` whose address
  link is stretched over it and an empty, non-focusable link overlays the photo (so
  middle-click, the context menu and the URL preview work there too), and no button sits
  inside an `<a>`. The slide animation is off under `prefers-reduced-motion`.
- **Motion**: the carousel slide, the loading shimmer and the "You are here" ring, all off
  under `prefers-reduced-motion`; a selected marker's row scrolls into view smoothly, or
  instantly under that preference. Leaflet's own pan and zoom animations are left as Leaflet
  draws them.
- **Skeleton loading**: until the first results arrive, six placeholders in the shape of the
  chosen layout (cards or rows), or in the Map one hairline box the size of the map, with a slow
  left-to-right shimmer; a later search dims the homes on screen (the Map's panel) to 55 % instead. Photos shimmer the same way until loaded, then fade in over 200 ms.
