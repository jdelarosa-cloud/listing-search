import { useEffect } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";

import type { ListingDetailResponse } from "../api/types";
import { FactsStrip } from "../components/FactsStrip";
import { LocationMap } from "../components/LocationMap";
import { PhotoCarousel } from "../components/PhotoCarousel";
import { DealBadge, PriceTag } from "../components/PriceTag";
import { WhyItFits } from "../components/WhyItFits";
import { describePriceRise, describeSources, formatDate, formatPrice, listingPath, normalizeMoney, plural } from "../format";
import { useListingDetail } from "../hooks/useListingDetail";
import { describeFieldError, filterKey, requestFromSearchParams } from "../searchState";

interface ListingDetailProps {
  /** The search currently on the results page (its query string and match count), when there is one. */
  resultsOnScreen?: { filters: string; total: number } | null;
}

/**
 * /listing/:source/:id?<the search it was opened from>. The query string is
 * the search page's own (see searchState.ts): targetBudget scores this
 * listing, and the whole string goes back on the back link.
 */
export function ListingDetail({ resultsOnScreen = null }: ListingDetailProps) {
  const { source = "", id = "" } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  // A link may carry shorthand ("60k"); the API is sent the plain decimal, as the search page does.
  const targetBudget = normalizeMoney(searchParams.get("targetBudget") ?? "");
  const state = useListingDetail(source, id, targetBudget);

  // Opening a card from far down the results would otherwise land mid-page.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [source, id]);

  // The count is only quoted when it belongs to the very filters this link goes back to (view and paging do not change it).
  const knownTotal = resultsOnScreen && resultsOnScreen.filters === filterKey(requestFromSearchParams(searchParams)) ? resultsOnScreen.total : null;

  return (
    <main className="container detail-page">
      <Link className="back-link" to={{ pathname: "/", search: location.search }}>
        <span aria-hidden="true">←</span> {knownTotal === null ? "Back to results" : `Back to your ${plural(knownTotal, "home", "homes")}`}
      </Link>

      {state.status === "loading" && <p className="status">Loading listing…</p>}

      {state.status === "not-found" && (
        <section className="empty-state">
          <h1>We couldn’t find that home</h1>
          <p>
            There is no listing {source}:{id}. It may have been removed from the feed.
          </p>
        </section>
      )}

      {state.status === "error" && (
        <div className="alert alert--error" role="alert">
          {state.error.kind === "validation" ? (
            <>
              <p>This link has a search value the listings API rejected:</p>
              <ul>
                {state.error.details.map((detail) => (
                  <li key={`${detail.field}:${detail.message}`}>{describeFieldError(detail)}</li>
                ))}
              </ul>
            </>
          ) : (
            <p>{state.error.message}</p>
          )}
        </div>
      )}

      {state.status === "success" && <ListingView listing={state.listing} linkSearch={location.search} />}
    </main>
  );
}

function ListingView({ listing, linkSearch }: { listing: ListingDetailResponse; linkSearch: string }) {
  const sources = describeSources(listing);
  const rise = describePriceRise(listing);
  return (
    <article className="detail">
      <PhotoCarousel key={listing.key} listing={listing} />

      <div className="detail__layout">
        <div className="detail__main">
          <header className="detail__header">
            <h1 className="detail__address">{listing.address}</h1>
            <p className="detail__place">
              {listing.city}, {listing.state} {listing.zip}
            </p>
            <DealBadge listing={listing} className="detail__deal" />
            <PriceTag listing={listing} className="detail__price" />
            {rise && <p className="detail__rise">{rise}</p>}
            {sources && <p className="detail__sources">{sources}</p>}
          </header>

          {listing.alsoListed.length > 0 && (
            <section className="detail__section" aria-labelledby="also-listed-title">
              <h2 id="also-listed-title">Also listed</h2>
              <ul className="also-listed">
                {listing.alsoListed.map((other) => (
                  <li key={other.key}>
                    <Link to={{ pathname: listingPath(other), search: linkSearch }}>
                      {other.source} · {formatPrice(other.price)} · listed {formatDate(other.listedDate)}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <FactsStrip listing={listing} />

          <section className="detail__section" aria-labelledby="about-title">
            <h2 id="about-title">About this home</h2>
            <p className="detail__description">{listing.description}</p>
          </section>

          <section className="detail__section" aria-labelledby="location-title">
            <h2 id="location-title">Location</h2>
            <LocationMap listing={listing} />
          </section>
        </div>

        <aside className="detail__aside">
          <WhyItFits listing={listing} />
        </aside>
      </div>
    </article>
  );
}
