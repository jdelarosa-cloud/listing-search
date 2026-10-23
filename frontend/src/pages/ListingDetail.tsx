import { useEffect } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";

import type { ListingDetailResponse } from "../api/types";
import { FactsStrip } from "../components/FactsStrip";
import { PhotoGallery } from "../components/PhotoGallery";
import { WhyThisMatch } from "../components/WhyThisMatch";
import { formatPrice, mapUrl } from "../format";
import { useListingDetail } from "../hooks/useListingDetail";

/**
 * /listing/:source/:id?<the search it was opened from>. The query string is
 * the search page's own (see searchState.ts): targetBudget scores this
 * listing, and the whole string goes back on the "Back to results" link.
 */
export function ListingDetail() {
  const { source = "", id = "" } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const targetBudget = searchParams.get("targetBudget") ?? "";
  const state = useListingDetail(source, id, targetBudget);

  // Opening a card from far down the results would otherwise land mid-page.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [source, id]);

  return (
    <main className="container detail-page">
      <Link className="back-link" to={{ pathname: "/", search: location.search }}>
        <span aria-hidden="true">←</span> Back to results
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
                  <li key={`${detail.field}:${detail.message}`}>{detail.message}</li>
                ))}
              </ul>
            </>
          ) : (
            <p>{state.error.message}</p>
          )}
        </div>
      )}

      {state.status === "success" && <ListingView listing={state.listing} targetBudget={targetBudget} />}
    </main>
  );
}

function ListingView({ listing, targetBudget }: { listing: ListingDetailResponse; targetBudget: string }) {
  return (
    <article className="detail">
      <PhotoGallery listing={listing} />

      <div className="detail__layout">
        <div className="detail__main">
          <header className="detail__header">
            <h1 className="detail__address">{listing.address}</h1>
            <p className="detail__place">
              {listing.city}, {listing.state} {listing.zip}
            </p>
            <p className="detail__price">{formatPrice(listing.price)}</p>
          </header>

          <FactsStrip listing={listing} />

          <section className="detail__section" aria-labelledby="about-title">
            <h2 id="about-title">About this home</h2>
            <p className="detail__description">{listing.description}</p>
          </section>

          <section className="detail__section" aria-labelledby="location-title">
            <h2 id="location-title">Location</h2>
            <p className="detail__location">
              <span>
                Coordinates {listing.latitude}, {listing.longitude}
              </span>
              <a href={mapUrl(listing.latitude, listing.longitude)} target="_blank" rel="noopener noreferrer">
                View on map<span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </p>
          </section>
        </div>

        <aside className="detail__aside">
          <WhyThisMatch listing={listing} targetBudget={targetBudget} />
        </aside>
      </div>
    </article>
  );
}
