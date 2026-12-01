import { useState, useEffect, useMemo } from 'react';
import { Plus, Trash2, Calendar, AlertCircle } from 'lucide-react';
import DashboardLayout from '../components/DashboardLayout';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../components/ui/alert-dialog';
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '../components/ui/pagination';
import PaginationWrapper from '../components/PaginationWrapper';
import { toast } from 'sonner';
import nonAttendanceDateService, { type NonAttendanceDate } from '../services/nonAttendanceDateService';
import { ListSkeleton } from '../components/LoadingSkeletons';

const DATES_PER_MONTH_PAGE = 15;

export default function NonAttendanceDatesPage() {
  const [dates, setDates] = useState<NonAttendanceDate[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<NonAttendanceDate | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [monthItemPage, setMonthItemPage] = useState(1);
  
  const [formData, setFormData] = useState({
    date: '',
    reason: '',
    description: '',
  });

  const [generateYear, setGenerateYear] = useState(new Date().getFullYear());

  useEffect(() => {
    loadDates();
  }, []);

  const loadDates = async () => {
    try {
      setLoading(true);
      const response = await nonAttendanceDateService.getNonAttendanceDates();
      setDates(response.data || []);
    } catch (error) {
      toast.error('Failed to load excluded dates');
    } finally {
      setLoading(false);
    }
  };

  const handleAddDate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await nonAttendanceDateService.createNonAttendanceDate(formData);
      toast.success('Date added successfully');
      setShowAddModal(false);
      setFormData({ date: '', reason: '', description: '' });
      loadDates();
    } catch (error: any) {
      toast.error(error?.message || 'Failed to add date');
    }
  };

  const handleGenerateWeekends = async () => {
    try {
      const response = await nonAttendanceDateService.generateWeekendsForYear(generateYear);
      toast.success(`Generated ${response.data?.count || 0} weekend dates for ${generateYear}`);
      setShowGenerateModal(false);
      loadDates();
    } catch (error: any) {
      toast.error(error?.message || 'Failed to generate weekends');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;

    setIsDeleting(true);
    try {
      await nonAttendanceDateService.deleteNonAttendanceDate(deleteTarget.id);
      toast.success('Date deleted successfully');
      setDeleteTarget(null);
      await loadDates();
    } catch (error: any) {
      toast.error(error?.message || 'Failed to delete date');
    } finally {
      setIsDeleting(false);
    }
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'long',
    });
  };

  const groupedMonths = useMemo(() => {
    const sorted = [...dates].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
    const groups = new Map<string, NonAttendanceDate[]>();
    sorted.forEach((date) => {
      const monthYear = new Date(date.date).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
      });
      const existing = groups.get(monthYear);
      if (existing) {
        existing.push(date);
      } else {
        groups.set(monthYear, [date]);
      }
    });
    return Array.from(groups, ([monthYear, monthDates]) => ({
      monthYear,
      dates: monthDates,
    }));
  }, [dates]);

  const totalPages = Math.max(1, groupedMonths.length);
  const safeCurrentPage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const activeMonthGroup = groupedMonths[safeCurrentPage - 1];
  const activeMonthDates = activeMonthGroup?.dates ?? [];
  const monthItemTotalPages = Math.max(
    1,
    Math.ceil(activeMonthDates.length / DATES_PER_MONTH_PAGE),
  );
  const safeMonthItemPage = Math.min(monthItemPage, monthItemTotalPages);
  const visibleMonthDates = activeMonthDates.slice(
    (safeMonthItemPage - 1) * DATES_PER_MONTH_PAGE,
    safeMonthItemPage * DATES_PER_MONTH_PAGE,
  );

  useEffect(() => {
    setMonthItemPage(1);
  }, [safeCurrentPage]);

  useEffect(() => {
    if (monthItemPage > monthItemTotalPages) {
      setMonthItemPage(monthItemTotalPages);
    }
  }, [monthItemPage, monthItemTotalPages]);

  return (
    <DashboardLayout>
      <div className="space-y-4 sm:space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="flex items-start gap-2 text-2xl leading-tight sm:text-3xl">
              <Calendar className="mt-1 size-6 shrink-0 sm:size-8" />
              Non-Attendance Dates
            </h1>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground sm:text-base">
              Manage dates excluded from attendance (holidays, weekends, etc.)
            </p>
          </div>
          <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto">
            <Button onClick={() => setShowGenerateModal(true)} variant="outline" className="w-full sm:w-auto">
              <Calendar className="mr-2 size-4" />
              Generate Weekends
            </Button>
            <Button onClick={() => setShowAddModal(true)} className="w-full sm:w-auto">
              <Plus className="mr-2 size-4" />
              Add Date
            </Button>
          </div>
        </div>

        {/* Info Alert */}
        <Card className="border-blue-200 bg-blue-50">
          <CardContent className="flex gap-3 p-4 sm:pt-6">
            <AlertCircle className="mt-0.5 size-5 shrink-0 text-blue-600" />
            <div className="min-w-0 text-sm text-blue-900">
              <p className="font-medium mb-1">How it works:</p>
              <ul className="list-disc list-inside space-y-1">
                <li>Excluded dates won't be counted in attendance calculations</li>
                <li>Weekends can be auto-generated for an entire year</li>
                <li>Add holidays and special dates manually</li>
                <li>These dates apply to all programs unless specified otherwise</li>
              </ul>
            </div>
          </CardContent>
        </Card>

        {/* Dates List */}
        {loading ? (
          <ListSkeleton rows={6} />
        ) : dates.length === 0 ? (
          <Card>
            <CardContent className="px-4 py-8 text-center text-sm text-muted-foreground">
              No excluded dates configured. Click "Add Date" or "Generate Weekends" to start.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {activeMonthGroup && (
              <Card key={activeMonthGroup.monthYear}>
                <CardHeader>
                  <CardTitle className="text-lg">{activeMonthGroup.monthYear}</CardTitle>
                  <CardDescription>
                    {activeMonthGroup.dates.length} excluded{' '}
                    {activeMonthGroup.dates.length === 1 ? 'date' : 'dates'}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    {visibleMonthDates.map((date) => {
                      const trimmedDescription = date.description?.trim();
                      const showDescription =
                        Boolean(trimmedDescription) &&
                        trimmedDescription!.toLowerCase() !== date.reason.trim().toLowerCase();

                      return (
                        <div
                          key={date.id}
                          className="flex items-start justify-between gap-3 rounded-lg border bg-muted/30 p-3 transition-colors hover:bg-muted/50"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-medium">{formatDate(date.date)}</div>
                            <div className="text-sm text-muted-foreground">{date.reason}</div>
                            {showDescription && (
                              <div className="text-xs text-muted-foreground mt-1">{trimmedDescription}</div>
                            )}
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete ${formatDate(date.date)}`}
                            onClick={() => setDeleteTarget(date)}
                            className="shrink-0 text-red-600 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
                {monthItemTotalPages > 1 && (
                  <div className="border-t bg-muted/30 px-6 py-3">
                    <PaginationWrapper
                      currentPage={safeMonthItemPage}
                      totalPages={monthItemTotalPages}
                      onPageChange={setMonthItemPage}
                      itemsCount={activeMonthDates.length}
                      itemsPerPage={DATES_PER_MONTH_PAGE}
                    />
                  </div>
                )}
              </Card>
            )}

            {totalPages > 1 && (
              <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-center text-xs text-muted-foreground sm:text-left sm:whitespace-nowrap">
                  Month {safeCurrentPage} of {totalPages} • {dates.length} excluded{' '}
                  {dates.length === 1 ? 'date' : 'dates'} total
                </p>
                <Pagination aria-label="Month pagination" className="w-full sm:w-auto">
                  <PaginationContent className="sm:justify-end">
                    <PaginationItem>
                      <PaginationPrevious
                        onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                        className={safeCurrentPage === 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                      />
                    </PaginationItem>

                    {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => {
                      if (
                        page === 1 ||
                        page === totalPages ||
                        (page >= safeCurrentPage - 1 && page <= safeCurrentPage + 1)
                      ) {
                        return (
                          <PaginationItem key={page}>
                            <PaginationLink
                              onClick={() => setCurrentPage(page)}
                              isActive={safeCurrentPage === page}
                              className="cursor-pointer"
                            >
                              {page}
                            </PaginationLink>
                          </PaginationItem>
                        );
                      }

                      if (page === safeCurrentPage - 2 || page === safeCurrentPage + 2) {
                        return (
                          <PaginationItem key={`ellipsis-${page}`}>
                            <PaginationEllipsis />
                          </PaginationItem>
                        );
                      }

                      return null;
                    })}

                    <PaginationItem>
                      <PaginationNext
                        onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                        className={
                          safeCurrentPage === totalPages ? 'pointer-events-none opacity-50' : 'cursor-pointer'
                        }
                      />
                    </PaginationItem>
                  </PaginationContent>
                </Pagination>
              </div>
            )}
          </div>
        )}

        {/* Add Date Modal */}
        <Dialog open={showAddModal} onOpenChange={setShowAddModal}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add Excluded Date</DialogTitle>
              <DialogDescription>
                Add a date that should be excluded from attendance calculations
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleAddDate} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="date">Date *</Label>
                <Input
                  id="date"
                  type="date"
                  value={formData.date}
                  onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="reason">Reason *</Label>
                <Input
                  id="reason"
                  value={formData.reason}
                  onChange={(e) => setFormData({ ...formData, reason: e.target.value })}
                  placeholder="e.g., National Holiday, Weekend, Program Break"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="description">Description (Optional)</Label>
                <Textarea
                  id="description"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Additional details..."
                  rows={3}
                />
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => setShowAddModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" className="w-full sm:w-auto">Add Date</Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        {/* Generate Weekends Modal */}
        <Dialog open={showGenerateModal} onOpenChange={setShowGenerateModal}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Generate Weekend Dates</DialogTitle>
              <DialogDescription>
                Automatically create excluded dates for all Saturdays and Sundays in a year
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="year">Year</Label>
                <Input
                  id="year"
                  type="number"
                  min={2020}
                  max={2100}
                  value={generateYear}
                  onChange={(e) => setGenerateYear(parseInt(e.target.value))}
                />
                <p className="text-xs text-muted-foreground">
                  This will create approximately 104 excluded dates (52 Saturdays + 52 Sundays)
                </p>
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button variant="outline" className="w-full sm:w-auto" onClick={() => setShowGenerateModal(false)}>
                  Cancel
                </Button>
                <Button onClick={handleGenerateWeekends} className="w-full sm:w-auto">
                  Generate Weekends
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
        {/* Delete Excluded Date Confirmation Dialog */}
        <AlertDialog
          open={deleteTarget !== null}
          onOpenChange={(open) => {
            if (!open && !isDeleting) {
              setDeleteTarget(null);
            }
          }}
        >
          <AlertDialogContent className="att-modal-panel p-6 gap-4">
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Excluded Date</AlertDialogTitle>
              <AlertDialogDescription>
                Are you sure you want to delete{' '}
                <span className="font-medium text-foreground">
                  {deleteTarget ? formatDate(deleteTarget.date) : 'this date'}
                </span>
                {deleteTarget?.reason ? ` (${deleteTarget.reason})` : ''}? Attendance will no longer exclude this date.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  void handleConfirmDelete();
                }}
                disabled={isDeleting}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {isDeleting ? 'Deleting...' : 'Delete'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </DashboardLayout>
  );
}
