import type { SearchResponse } from "../api/types";

interface PaginationProps {
  result: SearchResponse;
  busy: boolean;
  onPageChange: (page: number) => void;
}

/** Previous / Next under the results. Nothing to page through on a single page, so nothing is shown. */
export function Pagination({ result, busy, onPageChange }: PaginationProps) {
  if (result.totalPages <= 1 && result.page <= 1) return null;
  const hasPrevious = result.page > 1;
  const hasNext = result.page < result.totalPages;

  return (
    <nav className="pagination" aria-label="Pagination">
      <button
        type="button"
        className="button button--pill"
        onClick={() => onPageChange(result.page - 1)}
        disabled={busy || !hasPrevious}
      >
        <span aria-hidden="true">←</span> Previous
      </button>
      <button
        type="button"
        className="button button--pill"
        onClick={() => onPageChange(result.page + 1)}
        disabled={busy || !hasNext}
      >
        Next <span aria-hidden="true">→</span>
      </button>
    </nav>
  );
}
