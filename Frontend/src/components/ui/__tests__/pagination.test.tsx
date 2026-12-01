import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '../pagination';
import { PaginationWrapper } from '../../PaginationWrapper';

describe('Pagination UI primitive', () => {
  it('keeps Previous and Next full-width and h-9 even when size={undefined} is passed', () => {
    render(
      <Pagination>
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious size={undefined} />
          </PaginationItem>
          <PaginationItem>
            <PaginationLink isActive size={undefined}>
              1
            </PaginationLink>
          </PaginationItem>
          <PaginationItem>
            <PaginationLink>2</PaginationLink>
          </PaginationItem>
          <PaginationItem>
            <PaginationEllipsis />
          </PaginationItem>
          <PaginationItem>
            <PaginationNext size={undefined} />
          </PaginationItem>
        </PaginationContent>
      </Pagination>,
    );

    const prev = screen.getByLabelText('Go to previous page');
    const next = screen.getByLabelText('Go to next page');
    const activePage = screen.getByText('1');
    const inactivePage = screen.getByText('2');

    // Regression: size={undefined} previously fell back to size="icon" (size-9),
    // collapsing Previous/Next to 36px and causing text overlap onto page numbers.
    expect(prev.className).not.toMatch(/\bsize-9\b/);
    expect(prev.className).toContain('h-9');
    expect(prev.className).toContain('w-auto');

    expect(next.className).not.toMatch(/\bsize-9\b/);
    expect(next.className).toContain('h-9');
    expect(next.className).toContain('w-auto');

    // Uniform h-9 height and flexible width for multi-digit page numbers
    expect(activePage).toHaveAttribute('aria-current', 'page');
    expect(activePage.className).toContain('bg-primary');
    expect(activePage.className).toContain('text-primary-foreground');
    expect(activePage.className).toContain('h-9');
    expect(activePage.className).toContain('min-w-9');
    expect(activePage.className).not.toMatch(/\bsize-9\b/);

    expect(inactivePage).not.toHaveAttribute('aria-current');
    expect(inactivePage.className).toContain('h-9');
    expect(inactivePage.className).toContain('min-w-9');
    expect(inactivePage.className).toContain('cursor-pointer');
  });

  it('does not force w-full or mx-auto on Pagination nav so flex footers align cleanly', () => {
    render(
      <Pagination>
        <PaginationContent>
          <PaginationItem>
            <PaginationLink isActive>1</PaginationLink>
          </PaginationItem>
        </PaginationContent>
      </Pagination>,
    );

    const nav = screen.getByRole('navigation', { name: 'pagination' });
    expect(nav.className).toContain('w-auto');
    expect(nav.className).not.toMatch(/\bw-full\b/);
    expect(nav.className).not.toMatch(/\bmx-auto\b/);
  });
});

describe('PaginationWrapper', () => {
  it('renders ActivityLogsPage-style horizontal summary and navigates between pages', () => {
    const onPageChange = vi.fn();
    const { container } = render(
      <PaginationWrapper
        currentPage={1}
        totalPages={5}
        onPageChange={onPageChange}
        itemsCount={50}
        itemsPerPage={10}
      />,
    );

    const summary = screen.getByText('Showing 1 to 10 of 50 items');
    expect(summary).toBeInTheDocument();
    expect(summary.className).toContain('sm:whitespace-nowrap');

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain('sm:justify-between');

    fireEvent.click(screen.getByText('2'));
    expect(onPageChange).toHaveBeenCalledWith(2);

    fireEvent.click(screen.getByLabelText('Go to next page'));
    expect(onPageChange).toHaveBeenCalledWith(2);
  });

  it('centers controls when summary props are omitted and hides single page by default', () => {
    const { container, rerender } = render(
      <PaginationWrapper currentPage={1} totalPages={1} onPageChange={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();

    rerender(
      <PaginationWrapper currentPage={2} totalPages={4} onPageChange={vi.fn()} />,
    );
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain('justify-center');
    expect(screen.queryByText(/Showing/)).not.toBeInTheDocument();
  });
});

