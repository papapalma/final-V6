import React from 'react';
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from './ui/pagination';
import { cn } from './ui/utils';

interface PaginationWrapperProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  showWhenSinglePage?: boolean;
  className?: string;
  itemsCount?: number;
  itemsPerPage?: number;
}

/**
 * Standardized Pagination Component
 * 
 * Provides consistent pagination layout across all pages.
 * Shows first page, last page, current page ±1, and ellipsis for gaps.
 */
export const PaginationWrapper: React.FC<PaginationWrapperProps> = ({
  currentPage,
  totalPages,
  onPageChange,
  showWhenSinglePage = false,
  className = '',
  itemsCount,
  itemsPerPage,
}) => {
  // Don't show pagination if only 1 page (unless explicitly requested)
  if (totalPages <= 1 && !showWhenSinglePage) {
    return null;
  }

  const handlePrevious = () => {
    onPageChange(Math.max(1, currentPage - 1));
  };

  const handleNext = () => {
    onPageChange(Math.min(totalPages, currentPage + 1));
  };

  const hasSummary = itemsCount !== undefined && itemsPerPage !== undefined;
  const startItem =
    hasSummary && itemsCount > 0 ? (currentPage - 1) * itemsPerPage + 1 : 0;
  const endItem =
    hasSummary && itemsCount > 0
      ? Math.min(currentPage * itemsPerPage, itemsCount)
      : 0;

  return (
    <div
      className={cn(
        hasSummary
          ? 'flex w-full flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between'
          : 'flex w-full items-center justify-center',
        className,
      )}
    >
      {/* Optional: Show item range info matching ActivityLogsPage */}
      {hasSummary && (
        <p className="text-center text-xs text-muted-foreground sm:text-left sm:whitespace-nowrap">
          Showing {startItem} to {endItem} of {itemsCount}{' '}
          {itemsCount === 1 ? 'item' : 'items'}
        </p>
      )}

      {/* Pagination Controls */}
      <Pagination className={hasSummary ? 'w-full sm:w-auto' : undefined}>
        <PaginationContent className={hasSummary ? 'sm:justify-end' : undefined}>
          {/* Previous Button */}
          <PaginationItem>
            <PaginationPrevious
              onClick={handlePrevious}
              className={
                currentPage === 1
                  ? 'pointer-events-none opacity-50'
                  : 'cursor-pointer'
              }
            />
          </PaginationItem>

          {/* Page Numbers */}
          {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => {
            // Show first page, last page, current page, and pages adjacent to current
            if (
              page === 1 ||
              page === totalPages ||
              (page >= currentPage - 1 && page <= currentPage + 1)
            ) {
              return (
                <PaginationItem key={page}>
                  <PaginationLink
                    onClick={() => onPageChange(page)}
                    isActive={currentPage === page}
                    className="cursor-pointer"
                  >
                    {page}
                  </PaginationLink>
                </PaginationItem>
              );
            }

            // Show ellipsis for gaps
            if (page === currentPage - 2 || page === currentPage + 2) {
              return (
                <PaginationItem key={`ellipsis-${page}`}>
                  <PaginationEllipsis />
                </PaginationItem>
              );
            }

            return null;
          })}

          {/* Next Button */}
          <PaginationItem>
            <PaginationNext
              onClick={handleNext}
              className={
                currentPage === totalPages
                  ? 'pointer-events-none opacity-50'
                  : 'cursor-pointer'
              }
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  );
};

export default PaginationWrapper;
