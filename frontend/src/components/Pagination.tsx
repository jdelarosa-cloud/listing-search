import type { SearchResponse } from "../api/types";

interface PaginationProps {
  result: SearchResponse;
  busy: boolean;
  onPageChange: (page: number) => void;
}

export function describeRange(result: SearchResponse): string {
  if (result.total === 0) return "0 results";
  if (result.items.length === 0) return `0 of ${result.total} results on this page`;
  const first = (result.page - 1) * result.pageSize + 1;
  const last = first + result.items.length - 1;
  return `Showing ${first}–${last} of ${result.total} results`;
}

export function Pagination({ result, busy, onPageChange }: PaginationProps) {
  const hasPrevious = result.page > 1;
  const hasNext = result.page < result.totalPages;

  return (
    <nav className="pagination" aria-label="Pagination">
      <p className="pagination__summary" aria-live="polite">
        {describeRange(result)} · Page {result.page} of {Math.max(result.totalPages, 1)}
      </p>
      <div className="pagination__controls">
        <button
          type="button"
          className="button button--secondary button--compact"
          onClick={() => onPageChange(result.page - 1)}
          disabled={busy || !hasPrevious}
        >
          Previous
        </button>
        <button
          type="button"
          className="button button--secondary button--compact"
          onClick={() => onPageChange(result.page + 1)}
          disabled={busy || !hasNext}
        >
          Next
        </button>
      </div>
    </nav>
  );
}
