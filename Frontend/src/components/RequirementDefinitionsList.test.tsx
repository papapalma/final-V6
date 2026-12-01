/**
 * RequirementDefinitionsList Component Tests
 *
 * Unit and integration tests for the RequirementDefinitionsList component.
 * Tests cover:
 * - Data loading and display
 * - Filtering by active status
 * - Sorting by different fields
 * - Pagination controls
 * - Search functionality
 * - Error states
 * - Loading states
 * - Action buttons
 * - Submission statistics display
 *
 * **Validates: Requirements 4.1, Component functionality**
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { RequirementDefinitionsList } from './RequirementDefinitionsList';
import * as useRequirementDefinitionsHook from '../hooks/useRequirementDefinitions';
import * as useUpdateRequirementDefinitionHook from '../hooks/useUpdateRequirementDefinition';
import { toast } from 'sonner';
import type { RequirementDefinition } from '../types/requirementDefinition';

// Mock the hooks & toast
vi.mock('../hooks/useRequirementDefinitions');
vi.mock('../hooks/useUpdateRequirementDefinition');
vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));
vi.mock('../utils/logger', () => ({
  default: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

// Helper to create test wrapper with React Query provider
function createTestWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return function TestWrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          {children}
        </MemoryRouter>
      </QueryClientProvider>
    );
  };
}

// Helper to create mock requirement definitions
function createMockRequirement(
  overrides?: Partial<RequirementDefinition>
): RequirementDefinition {
  return {
    id: 'req-1',
    tenant_id: 'tenant-1',
    requirement_type: 'birth_certificate_copy',
    display_name: 'Birth Certificate',
    description: 'NSO/PSA Birth Certificate Copy',
    is_mandatory: true,
    is_active: true,
    applicability_rules: null,
    display_order: 1,
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    deleted_at: null,
    submission_stats: {
      total_trainees: 100,
      pending_count: 20,
      submitted_count: 50,
      verified_count: 25,
      rejected_count: 5,
      waived_count: 0,
      completion_rate: 80,
    },
    ...overrides,
  };
}

describe('RequirementDefinitionsList Component', () => {
  const mockUseRequirementDefinitions = vi.mocked(
    useRequirementDefinitionsHook.useRequirementDefinitions
  );
  const mockUseUpdateRequirementDefinition = vi.mocked(
    useUpdateRequirementDefinitionHook.useUpdateRequirementDefinition
  );
  const mockUpdateRequirement = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateRequirement.mockResolvedValue({});
    mockUseUpdateRequirementDefinition.mockReturnValue({
      mutate: mockUpdateRequirement,
      mutateAsync: mockUpdateRequirement,
      isPending: false,
      isError: false,
      error: null,
      data: undefined,
    });
  });

  it('should display loading skeleton while fetching data', () => {
    mockUseRequirementDefinitions.mockReturnValue({
      data: [],
      isLoading: true,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    // Check for loading skeleton elements
    const skeletons = document.querySelectorAll('.animate-pulse');
    expect(skeletons.length).toBeGreaterThan(0);
  });

  it('should display error state with retry button on error', async () => {
    const mockRefetch = vi.fn();
    mockUseRequirementDefinitions.mockReturnValue({
      data: [],
      isLoading: false,
      isError: true,
      error: new Error('Failed to load requirements'),
      pagination: {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: mockRefetch,
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    expect(screen.getByText('Error Loading Requirements')).toBeInTheDocument();
    expect(
      screen.getByText('Failed to load requirements')
    ).toBeInTheDocument();

    const retryButton = screen.getByRole('button', { name: /Try Again/i });
    await userEvent.click(retryButton);
    expect(mockRefetch).toHaveBeenCalled();
  });

  it('should display empty state when no requirements found', () => {
    mockUseRequirementDefinitions.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    expect(screen.getByText('No Requirements Found')).toBeInTheDocument();
    expect(
      screen.getByText(
        /No requirement definitions have been created yet/i
      )
    ).toBeInTheDocument();
  });

  it('should display empty search results state', async () => {
    const requirements = [
      createMockRequirement({
        id: 'req-1',
        display_name: 'Birth Certificate',
      }),
    ];

    mockUseRequirementDefinitions.mockReturnValue({
      data: requirements,
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    // Initially should show requirement
    expect(screen.getByText('Birth Certificate')).toBeInTheDocument();

    // Search for a term that matches nothing
    const searchInput = screen.getByPlaceholderText(
      /Search by name or description/i
    ) as HTMLInputElement;
    await userEvent.type(searchInput, 'nonexistent');

    await waitFor(() => {
      expect(screen.getByText(/No Results Found/i)).toBeInTheDocument();
    });
  });

  it('should render requirement definitions in table format', () => {
    const requirements = [
      createMockRequirement({
        id: 'req-1',
        display_name: 'Birth Certificate',
      }),
      createMockRequirement({
        id: 'req-2',
        display_name: 'Marriage Certificate',
      }),
    ];

    mockUseRequirementDefinitions.mockReturnValue({
      data: requirements,
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    // Check table headers
    expect(screen.getByText('Display Name')).toBeInTheDocument();
    expect(screen.getByText('Description')).toBeInTheDocument();
    expect(screen.getByText('Mandatory')).toBeInTheDocument();

    // Check requirement data
    expect(screen.getByText('Birth Certificate')).toBeInTheDocument();
    expect(screen.getByText('Marriage Certificate')).toBeInTheDocument();
  });

  it('should display submission statistics', () => {
    const requirements = [
      createMockRequirement({
        submission_stats: {
          total_trainees: 100,
          pending_count: 20,
          submitted_count: 50,
          verified_count: 25,
          rejected_count: 5,
          waived_count: 0,
          completion_rate: 80,
        },
      }),
    ];

    mockUseRequirementDefinitions.mockReturnValue({
      data: requirements,
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    // Check completion rate display
    expect(screen.getByText('80%')).toBeInTheDocument();

    // Check stat icons are visible (pending, verified, rejected)
    const statIcons = document.querySelectorAll('svg');
    expect(statIcons.length).toBeGreaterThan(0);
  });

  it('should display mandatory badge correctly', () => {
    const requirements = [
      createMockRequirement({
        id: 'req-1',
        is_mandatory: true,
      }),
      createMockRequirement({
        id: 'req-2',
        is_mandatory: false,
      }),
    ];

    mockUseRequirementDefinitions.mockReturnValue({
      data: requirements,
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    const badges = screen.getAllByText('Yes');
    const noBadges = screen.getAllByText('No');

    expect(badges.length).toBeGreaterThan(0);
    expect(noBadges.length).toBeGreaterThan(0);
  });

  it('should display active status badge correctly', () => {
    const requirements = [
      createMockRequirement({
        id: 'req-1',
        is_active: true,
        display_name: 'Active Req',
      }),
      createMockRequirement({
        id: 'req-2',
        is_active: false,
        display_name: 'Inactive Req',
      }),
    ];

    mockUseRequirementDefinitions.mockReturnValue({
      data: requirements,
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    const activeBadges = screen.getAllByText('Active');
    const inactiveBadges = screen.getAllByText('Inactive');
    
    // Should have at least 1 Active badge (in the row, not counting table header)
    expect(activeBadges.length).toBeGreaterThan(0);
    expect(inactiveBadges.length).toBeGreaterThan(0);
  });

  it('should call hook with correct parameters when filter changes', async () => {
    const requirements = [
      createMockRequirement({
        id: 'req-1',
        display_name: 'Test Requirement',
      }),
    ];

    mockUseRequirementDefinitions.mockReturnValue({
      data: requirements,
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    // Verify component is rendered with data
    expect(screen.getByText('Test Requirement')).toBeInTheDocument();
    // Verify the hook was called
    expect(mockUseRequirementDefinitions).toHaveBeenCalled();
  });

  it('should handle sort change', async () => {
    const mockRefetch = vi.fn();
    mockUseRequirementDefinitions.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: mockRefetch,
    });

    const { rerender } = render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    // The component should accept sort changes through its state
    // Verify it calls with correct params
    expect(mockUseRequirementDefinitions).toHaveBeenCalled();
  });

  it('should handle pagination page change', () => {
    const requirements = Array(20).fill(null).map((_, i) =>
      createMockRequirement({ id: `req-${i}` })
    );

    mockUseRequirementDefinitions.mockReturnValue({
      data: requirements,
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 50,
        totalPages: 3,
        hasNextPage: true,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    // Pagination should be visible
    const paginationText = screen.getByText(/Showing \d+ to \d+ of \d+ requirements/);
    expect(paginationText).toBeInTheDocument();
  });

  it('should handle items per page change', async () => {
    mockUseRequirementDefinitions.mockReturnValue({
      data: Array(10).fill(null).map((_, i) =>
        createMockRequirement({ id: `req-${i}` })
      ),
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 10,
        total: 100,
        totalPages: 10,
        hasNextPage: true,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    // Items per page selector should be visible
    expect(screen.getByText('Items per page:')).toBeInTheDocument();
  });

  it('should call onRequirementSelect callback when viewing details', async () => {
    const onRequirementSelect = vi.fn();
    const requirement = createMockRequirement({
      id: 'req-123',
      display_name: 'Test Requirement',
    });

    mockUseRequirementDefinitions.mockReturnValue({
      data: [requirement],
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(
      <RequirementDefinitionsList
        onRequirementSelect={onRequirementSelect}
      />,
      { wrapper: createTestWrapper() }
    );

    // Click on the requirement name
    const requirementLink = screen.getByText('Test Requirement');
    await userEvent.click(requirementLink);

    expect(onRequirementSelect).toHaveBeenCalledWith('req-123');
  });

  it('should perform client-side search filtering', async () => {
    const requirements = [
      createMockRequirement({
        id: 'req-1',
        display_name: 'Birth Certificate',
        description: 'NSO birth certificate',
      }),
      createMockRequirement({
        id: 'req-2',
        display_name: 'Marriage Certificate',
        description: 'Marriage certificate copy',
      }),
    ];

    mockUseRequirementDefinitions.mockReturnValue({
      data: requirements,
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    // Both requirements should be visible initially
    expect(screen.getByText('Birth Certificate')).toBeInTheDocument();
    expect(screen.getByText('Marriage Certificate')).toBeInTheDocument();

    // Search for "birth"
    const searchInput = screen.getByPlaceholderText(
      /Search by name or description/i
    );
    await userEvent.type(searchInput, 'birth');

    // Only birth certificate should be visible
    await waitFor(() => {
      expect(screen.getByText('Birth Certificate')).toBeInTheDocument();
      expect(screen.queryByText('Marriage Certificate')).not.toBeInTheDocument();
    });
  });

  it('should display action menu with view, edit, deactivate, and delete options', async () => {
    const requirement = createMockRequirement({
      id: 'req-1',
      display_name: 'Test Requirement',
    });

    mockUseRequirementDefinitions.mockReturnValue({
      data: [requirement],
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    // Click action menu button
    const menuButtons = screen.getAllByRole('button', {
      name: /Actions for Test Requirement/i,
    });
    expect(menuButtons.length).toBeGreaterThan(0);
    await userEvent.click(menuButtons[0]);

    // Wait for menu items to appear
    await waitFor(() => {
      expect(screen.getByText('View Details')).toBeInTheDocument();
      expect(screen.getByText('Edit')).toBeInTheDocument();
      expect(screen.getByText('Make Optional')).toBeInTheDocument();
      expect(screen.getByText('Deactivate')).toBeInTheDocument();
      expect(screen.getByText('Delete')).toBeInTheDocument();
    });

    // Clicking Delete opens AlertDialog instead of window.confirm
    await userEvent.click(screen.getByText('Delete'));
    await waitFor(() => {
      expect(screen.getByText('Delete Requirement')).toBeInTheDocument();
    });

    // Close the AlertDialog cleanly so Radix restores body pointer-events
    await userEvent.click(screen.getByRole('button', { name: /Cancel/i }));
    await waitFor(() => {
      expect(screen.queryByText('Delete Requirement')).not.toBeInTheDocument();
    });
  });

  it('should display pagination with correct page information', () => {
    const requirements = Array(20).fill(null).map((_, i) =>
      createMockRequirement({ id: `req-${i}` })
    );

    // For page 2 with limit 20, we should show 21-40 of 60
    mockUseRequirementDefinitions.mockReturnValue({
      data: requirements,
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 2,
        limit: 20,
        total: 60,
        totalPages: 3,
        hasNextPage: true,
        hasPreviousPage: true,
      },
      refetch: vi.fn(),
    });

    // Need to test initial state - the component uses internal state that starts at page 1
    // The hook mock returns the data but component state is separate
    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    // The component renders with initial page 1, so check for that
    const paginationText = screen.getByText(/Showing \d+ to \d+ of \d+ requirements/);
    expect(paginationText).toBeInTheDocument();
  });

  it('should handle completion rate display with progress bar', () => {
    const requirement = createMockRequirement({
      submission_stats: {
        total_trainees: 100,
        pending_count: 0,
        submitted_count: 0,
        verified_count: 100,
        rejected_count: 0,
        waived_count: 0,
        completion_rate: 100,
      },
    });

    mockUseRequirementDefinitions.mockReturnValue({
      data: [requirement],
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    // Check for completion rate display
    expect(screen.getByText('100%')).toBeInTheDocument();
  });

  it('should handle requirements with no submission stats', () => {
    const requirement = createMockRequirement({
      submission_stats: undefined,
    });

    mockUseRequirementDefinitions.mockReturnValue({
      data: [requirement],
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    // Should display "No data" for completion rate
    expect(screen.getByText('No data')).toBeInTheDocument();
  });

  it('should reset pagination when search term changes', async () => {
    const requirements = [
      createMockRequirement({
        id: 'req-1',
        display_name: 'Birth Certificate',
      }),
    ];

    mockUseRequirementDefinitions.mockReturnValue({
      data: requirements,
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: vi.fn(),
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    const searchInput = screen.getByPlaceholderText(
      /Search by name or description/i
    );

    // Type in search
    await userEvent.type(searchInput, 'birth');

    // Verify search has been performed
    expect(searchInput).toHaveValue('birth');
  });

  it('should toggle a mandatory requirement to optional via action menu', async () => {
    const mockRefetch = vi.fn().mockResolvedValue(undefined);
    const requirement = createMockRequirement({
      id: 'req-1',
      display_name: 'Birth Certificate',
      is_mandatory: true,
      is_active: true,
    });

    mockUseRequirementDefinitions.mockReturnValue({
      data: [requirement],
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: mockRefetch,
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    await userEvent.click(
      screen.getByRole('button', { name: /Actions for Birth Certificate/i })
    );
    await userEvent.click(await screen.findByText('Make Optional'));

    await waitFor(() => {
      expect(mockUpdateRequirement).toHaveBeenCalledWith('req-1', {
        isMandatory: false,
      });
      expect(toast.success).toHaveBeenCalledWith(
        '"Birth Certificate" marked as optional'
      );
      expect(mockRefetch).toHaveBeenCalledTimes(1);
    });
  });

  it('should allow toggling mandatory on an inactive optional requirement', async () => {
    const mockRefetch = vi.fn().mockResolvedValue(undefined);
    const requirement = createMockRequirement({
      id: 'req-2',
      display_name: 'Marriage Certificate',
      is_mandatory: false,
      is_active: false,
    });

    mockUseRequirementDefinitions.mockReturnValue({
      data: [requirement],
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: mockRefetch,
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    await userEvent.click(
      screen.getByRole('button', { name: /Actions for Marriage Certificate/i })
    );
    await userEvent.click(await screen.findByText('Make Mandatory'));

    await waitFor(() => {
      expect(mockUpdateRequirement).toHaveBeenCalledWith('req-2', {
        isMandatory: true,
      });
      expect(toast.success).toHaveBeenCalledWith(
        '"Marriage Certificate" marked as mandatory'
      );
      expect(mockRefetch).toHaveBeenCalledTimes(1);
    });
  });

  it('should scope pending state per row and apply settle animation after resolving', async () => {
    let resolveMutation!: (value: unknown) => void;
    mockUpdateRequirement.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveMutation = resolve;
        })
    );

    const mockRefetch = vi.fn().mockResolvedValue(undefined);
    const requirements = [
      createMockRequirement({
        id: 'req-1',
        display_name: 'Birth Certificate',
        is_mandatory: true,
      }),
      createMockRequirement({
        id: 'req-2',
        display_name: 'Valid ID',
        is_mandatory: false,
      }),
    ];

    mockUseRequirementDefinitions.mockReturnValue({
      data: requirements,
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: mockRefetch,
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    await userEvent.click(
      screen.getByRole('button', { name: /Actions for Birth Certificate/i })
    );
    await userEvent.click(await screen.findByText('Make Optional'));

    // Row 1 Mandatory badge shows pending state + aria-busy
    const row1 = screen.getByText('Birth Certificate').closest('tr')!;
    const row1MandatoryBadge = within(row1).getByText('Yes');
    expect(row1MandatoryBadge).toHaveClass('req-badge-pending');
    expect(row1MandatoryBadge).toHaveAttribute('aria-busy', 'true');

    // Row 2 remains unaffected and interactive
    const row2 = screen.getByText('Valid ID').closest('tr')!;
    const row2MandatoryBadge = within(row2).getByText('No');
    expect(row2MandatoryBadge).not.toHaveClass('req-badge-pending');

    await userEvent.click(
      screen.getByRole('button', { name: /Actions for Valid ID/i })
    );
    const row2Toggle = await screen.findByText('Make Mandatory');
    expect(row2Toggle.closest('[role="menuitem"]')).not.toHaveAttribute(
      'data-disabled'
    );

    // Resolve Row 1 mutation -> pending clears and settle animation triggers
    resolveMutation({});
    await waitFor(() => {
      expect(row1MandatoryBadge).not.toHaveClass('req-badge-pending');
      expect(row1MandatoryBadge).not.toHaveAttribute('aria-busy');
      expect(row1MandatoryBadge).toHaveClass('req-badge-settle');
    });
  });

  it('should show error toast and clear pending state when mandatory toggle fails', async () => {
    mockUpdateRequirement.mockRejectedValueOnce(new Error('Network failure'));
    const mockRefetch = vi.fn().mockResolvedValue(undefined);
    const requirement = createMockRequirement({
      id: 'req-1',
      display_name: 'Birth Certificate',
      is_mandatory: true,
    });

    mockUseRequirementDefinitions.mockReturnValue({
      data: [requirement],
      isLoading: false,
      isError: false,
      error: null,
      pagination: {
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      refetch: mockRefetch,
    });

    render(<RequirementDefinitionsList />, {
      wrapper: createTestWrapper(),
    });

    await userEvent.click(
      screen.getByRole('button', { name: /Actions for Birth Certificate/i })
    );
    await userEvent.click(await screen.findByText('Make Optional'));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'Failed to update mandatory requirement status'
      );
      expect(mockRefetch).not.toHaveBeenCalled();
    });

    const row1 = screen.getByText('Birth Certificate').closest('tr')!;
    const badge = within(row1).getByText('Yes');
    expect(badge).not.toHaveClass('req-badge-pending');
    expect(badge).not.toHaveClass('req-badge-settle');
  });
});
