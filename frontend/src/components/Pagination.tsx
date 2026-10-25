import type { SearchResponse } from "../api/types";

interface PaginationProps {
  result: SearchResponse;
  busy: boolean;
  onPageChange: (page: number) => void;
}

export function Pagination({ result, busy, onPageChange }: PaginationProps) {
  const hasPrevious = result.page > 1;
  const hasNext = result.page < result.totalPages;

  return (
    <nav className="pagination" aria-label="Pagination">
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
    </nav>
  );
}
