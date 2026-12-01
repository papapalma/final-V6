import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import NonAttendanceDatesPage from '../NonAttendanceDatesPage';
import nonAttendanceDateService, {
  type NonAttendanceDate,
} from '../../services/nonAttendanceDateService';

vi.mock('../../components/DashboardLayout', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('../../services/nonAttendanceDateService', () => ({
  default: {
    getNonAttendanceDates: vi.fn(),
    createNonAttendanceDate: vi.fn(),
    generateWeekendsForYear: vi.fn(),
    deleteNonAttendanceDate: vi.fn(),
  },
}));

const makeDate = (index: number, overrides: Partial<NonAttendanceDate> = {}): NonAttendanceDate => {
  const day = String(index).padStart(2, '0');
  return {
    id: `date-${index}`,
    date: `2026-11-${day}T12:00:00.000Z`,
    reason: `Excluded Reason ${index}`,
    description: `Excluded Reason ${index}`,
    is_recurring: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
};

describe('NonAttendanceDatesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opens styled AlertDialog instead of window.confirm when deleting a date', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const sample = makeDate(15, {
      reason: 'Oriental Mindoro Founding Anniversary',
      description: 'Oriental Mindoro Founding Anniversary',
    });

    vi.mocked(nonAttendanceDateService.getNonAttendanceDates)
      .mockResolvedValueOnce({ success: true, data: [sample] } as any)
      .mockResolvedValueOnce({ success: true, data: [] } as any);
    vi.mocked(nonAttendanceDateService.deleteNonAttendanceDate).mockResolvedValueOnce({
      success: true,
      data: null,
    } as any);

    render(<NonAttendanceDatesPage />);

    // Wait for list to load and confirm duplicate description is hidden (shown only once)
    await waitFor(() => {
      expect(screen.getAllByText('Oriental Mindoro Founding Anniversary')).toHaveLength(1);
    });

    const deleteTrigger = screen.getByRole('button', { name: /Delete .*November 15, 2026/i });
    fireEvent.click(deleteTrigger);

    // Must never call native browser confirm()
    expect(confirmSpy).not.toHaveBeenCalled();

    // Styled AlertDialog should be open with date details
    expect(await screen.findByText('Delete Excluded Date')).toBeInTheDocument();
    expect(
      screen.getByText(/Attendance will no longer exclude this date/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(nonAttendanceDateService.deleteNonAttendanceDate).toHaveBeenCalledWith('date-15');
    });

    confirmSpy.mockRestore();
  });

  it('keeps an entire month in one card (even >10 dates) and paginates by whole month', async () => {
    const novDates = Array.from({ length: 12 }, (_, idx) =>
      makeDate(idx + 1, {
        reason: idx === 0 ? 'Bonifacio Day' : `Nov Weekend ${idx + 1}`,
        description: idx === 0 ? 'Regular national holiday' : `Nov Weekend ${idx + 1}`,
      }),
    );
    const decDates = [1, 5, 6].map((day) =>
      makeDate(day, {
        id: `dec-${day}`,
        date: `2026-12-${String(day).padStart(2, '0')}T12:00:00.000Z`,
        reason: `Dec Holiday ${day}`,
        description: `Dec Holiday ${day}`,
      }),
    );

    vi.mocked(nonAttendanceDateService.getNonAttendanceDates).mockResolvedValueOnce({
      success: true,
      data: [...decDates, ...novDates],
    } as any);

    render(<NonAttendanceDatesPage />);

    // Page 1 shows all 12 November dates together in one card with full month count
    await waitFor(() => {
      expect(screen.getByText('November 2026')).toBeInTheDocument();
      expect(screen.getByText('12 excluded dates')).toBeInTheDocument();
      expect(screen.getByText('Month 1 of 2 • 15 excluded dates total')).toBeInTheDocument();
    });

    // Distinct description is shown; duplicate description is suppressed; 12th date is not split off
    expect(screen.getByText('Bonifacio Day')).toBeInTheDocument();
    expect(screen.getByText('Regular national holiday')).toBeInTheDocument();
    expect(screen.getAllByText('Nov Weekend 2')).toHaveLength(1);
    expect(screen.getByText('Nov Weekend 12')).toBeInTheDocument();
    expect(screen.queryByText('December 2026')).not.toBeInTheDocument();

    // Navigate to page 2 -> December 2026 card with all 3 dates
    fireEvent.click(screen.getByLabelText('Go to next page'));

    await waitFor(() => {
      expect(screen.getByText('December 2026')).toBeInTheDocument();
      expect(screen.getByText('3 excluded dates')).toBeInTheDocument();
      expect(screen.getByText('Month 2 of 2 • 15 excluded dates total')).toBeInTheDocument();
    });
    expect(screen.getByText('Dec Holiday 1')).toBeInTheDocument();
    expect(screen.getByText('Dec Holiday 6')).toBeInTheDocument();
    expect(screen.queryByText('November 2026')).not.toBeInTheDocument();
  });

  it('paginates within a heavy month (>15 dates) while keeping true month count and resetting on month change', async () => {
    const novDates = Array.from({ length: 25 }, (_, idx) =>
      makeDate(idx + 1, {
        reason: `Nov Custom ${idx + 1}`,
        description: `Nov Custom ${idx + 1}`,
      }),
    );
    const decDates = [1, 2].map((day) =>
      makeDate(day, {
        id: `dec-${day}`,
        date: `2026-12-${String(day).padStart(2, '0')}T12:00:00.000Z`,
        reason: `Dec Custom ${day}`,
        description: `Dec Custom ${day}`,
      }),
    );

    vi.mocked(nonAttendanceDateService.getNonAttendanceDates).mockResolvedValueOnce({
      success: true,
      data: [...novDates, ...decDates],
    } as any);

    render(<NonAttendanceDatesPage />);

    // True full month count is preserved while rendering 15 dates on page 1
    await waitFor(() => {
      expect(screen.getByText('November 2026')).toBeInTheDocument();
      expect(screen.getByText('25 excluded dates')).toBeInTheDocument();
      expect(screen.getByText('Showing 1 to 15 of 25 items')).toBeInTheDocument();
    });
    expect(screen.getByText('Nov Custom 15')).toBeInTheDocument();
    expect(screen.queryByText('Nov Custom 16')).not.toBeInTheDocument();

    // Paginate inside November card
    const innerNav = screen.getByRole('navigation', { name: 'pagination' });
    fireEvent.click(within(innerNav).getByLabelText('Go to next page'));

    await waitFor(() => {
      expect(screen.getByText('Showing 16 to 25 of 25 items')).toBeInTheDocument();
    });
    expect(screen.getByText('Nov Custom 16')).toBeInTheDocument();
    expect(screen.getByText('Nov Custom 25')).toBeInTheDocument();
    expect(screen.queryByText('Nov Custom 1')).not.toBeInTheDocument();

    // Switch to December via outer month pagination, then back to November -> inner page resets to 1
    const monthNav = screen.getByRole('navigation', { name: 'Month pagination' });
    fireEvent.click(within(monthNav).getByLabelText('Go to next page'));

    await waitFor(() => {
      expect(screen.getByText('December 2026')).toBeInTheDocument();
      expect(screen.getByText('2 excluded dates')).toBeInTheDocument();
    });

    fireEvent.click(within(monthNav).getByLabelText('Go to previous page'));

    await waitFor(() => {
      expect(screen.getByText('Showing 1 to 15 of 25 items')).toBeInTheDocument();
    });
    expect(screen.getByText('Nov Custom 1')).toBeInTheDocument();
  });
});
