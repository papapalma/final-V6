import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import {
  Clock,
  CheckCircle2,
  XCircle,
  HelpCircle,
  GraduationCap,
  Calendar,
  ChevronDown,
} from 'lucide-react';
import DashboardLayout from '../components/DashboardLayout';
import { Card, CardContent } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import PaginationWrapper from '../components/PaginationWrapper';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Skeleton } from '../components/ui/skeleton';
import { toast } from 'sonner';
import api from '../services/api';
import logger from '../utils/logger';
import {
  ApplicationStatus,
  TraineeApplication,
  normalizeTraineeApplication,
} from '../utils/traineeApplication';

interface StatusMeta {
  label: string;
  Icon: LucideIcon;
  tone: string;
  iconBg: string;
  iconColor: string;
  badgeClass: string;
  message: string;
  steps: string[];
}

const STATUS_META: Record<ApplicationStatus, StatusMeta> = {
  pending: {
    label: 'Pending review',
    Icon: Clock,
    tone: 'border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100',
    iconBg: 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300',
    iconColor: 'text-amber-600 dark:text-amber-400',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
    message: 'Your application is under review. We will notify you once a decision has been made.',
    steps: [
      'Wait for staff review and approval',
      'Check your email and notifications for updates',
    ],
  },
  approved: {
    label: 'Approved',
    Icon: CheckCircle2,
    tone: 'border-green-200 bg-green-50 text-green-950 dark:border-green-900/60 dark:bg-green-950/30 dark:text-green-100',
    iconBg: 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-300',
    iconColor: 'text-green-600 dark:text-green-400',
    badgeClass: 'bg-green-50 text-green-700 border-green-200 dark:bg-green-950/40 dark:text-green-300 dark:border-green-800',
    message: 'Congratulations! Your application has been approved.',
    steps: [
      'Check the Programs page for your class schedule',
      'Complete any pending requirements',
      'Watch for announcements from staff',
    ],
  },
  completed: {
    label: 'Approved',
    Icon: CheckCircle2,
    tone: 'border-green-200 bg-green-50 text-green-950 dark:border-green-900/60 dark:bg-green-950/30 dark:text-green-100',
    iconBg: 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-300',
    iconColor: 'text-green-600 dark:text-green-400',
    badgeClass: 'bg-green-50 text-green-700 border-green-200 dark:bg-green-950/40 dark:text-green-300 dark:border-green-800',
    message: 'Congratulations! Your application has been approved.',
    steps: [
      'Check the Programs page for your class schedule',
      'Complete any pending requirements',
      'Watch for announcements from staff',
    ],
  },
  rejected: {
    label: 'Rejected',
    Icon: XCircle,
    tone: 'border-red-200 bg-red-50 text-red-950 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-100',
    iconBg: 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300',
    iconColor: 'text-red-600 dark:text-red-400',
    badgeClass: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800',
    message: 'Unfortunately, your application was not approved. You can submit a new application after reviewing the feedback.',
    steps: [
      'Review the reason below',
      'You can apply again to this or another program',
      'Contact staff through Messenger for more information',
    ],
  },
  unknown: {
    label: 'Status unavailable',
    Icon: HelpCircle,
    tone: 'border-border bg-muted text-foreground',
    iconBg: 'bg-background text-muted-foreground border border-border',
    iconColor: 'text-muted-foreground',
    badgeClass: 'bg-muted text-muted-foreground border-border',
    message: "We couldn't read this application's status. Please contact staff.",
    steps: [
      'Contact staff through Messenger to verify your application status',
    ],
  },
};

function formatDate(value?: string | null, withTime = false): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  if (withTime) {
    return date.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatSchedule(start?: string | null, end?: string | null): string {
  const startText = formatDate(start);
  const endText = formatDate(end);
  if (startText && endText) return `${startText} – ${endText}`;
  if (startText) return `Starts ${startText}`;
  if (endText) return `Ends ${endText}`;
  return 'Schedule to be announced';
}

function capitalize(value: string): string {
  if (!value) return '';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export default function TraineeApplicationsPage() {
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotion();
  const [applications, setApplications] = useState<TraineeApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedApplication, setSelectedApplication] = useState<TraineeApplication | null>(null);
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false);
  const [submittedInfoOpen, setSubmittedInfoOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  useEffect(() => {
    fetchApplications();
  }, []);

  const fetchApplications = async () => {
    try {
      setLoading(true);
      const response = await api.get('/registrations/me');
      const rows = Array.isArray(response.data) ? response.data : [];
      setApplications(rows.map(normalizeTraineeApplication));
    } catch (error) {
      logger.error('Failed to fetch applications', { error });
      toast.error('Failed to load your applications');
    } finally {
      setLoading(false);
    }
  };

  const openDetailsModal = (application: TraineeApplication) => {
    setSelectedApplication(application);
    setSubmittedInfoOpen(false);
    setDetailsDialogOpen(true);
  };

  const selectedMeta = selectedApplication ? STATUS_META[selectedApplication.status] : null;

  const applicantFields = selectedApplication
    ? [
        { label: 'Full name', value: selectedApplication.applicant.fullName },
        { label: 'Email', value: selectedApplication.applicant.email },
        { label: 'Phone', value: selectedApplication.applicant.phone },
        { label: 'Sex', value: selectedApplication.applicant.sex },
        { label: 'Birth date', value: formatDate(selectedApplication.applicant.birthDate) || selectedApplication.applicant.birthDate },
        { label: 'Address', value: selectedApplication.applicant.address },
        { label: 'Education', value: selectedApplication.applicant.education },
        { label: 'Classification', value: selectedApplication.applicant.classification },
        { label: 'Employment status', value: selectedApplication.applicant.employmentStatus },
      ].filter((field) => field.value.trim().length > 0)
    : [];

  return (
    <DashboardLayout title="Applications">
      <div className="space-y-6">
        {/* Header */}
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">My Program Applications</h1>
          <p className="text-muted-foreground mt-2">Track the status of your program applications</p>
        </div>

        {/* Empty State or Applications List */}
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 2 }).map((_, i) => (
              <Card key={i}>
                <CardContent className="p-4">
                  <div className="space-y-3">
                    <Skeleton className="h-6 w-1/4" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-2/3" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : applications.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-16 text-center">
              <GraduationCap className="h-12 w-12 text-muted-foreground mb-4" />
              <p className="text-lg font-bold text-gray-900 dark:text-white">No applications yet</p>
              <p className="text-muted-foreground mt-2">
                You haven&apos;t applied to any programs yet. Visit the Available Programs page to apply.
              </p>
              <Button onClick={() => navigate('/trainee/programs')} className="mt-4 py-2 px-3.5">
                Browse Programs
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {(() => {
              const totalPages = Math.ceil(applications.length / itemsPerPage);
              const startIndex = (currentPage - 1) * itemsPerPage;
              const paginatedApplications = applications.slice(startIndex, startIndex + itemsPerPage);

              return (
                <>
                  {paginatedApplications.map((application) => {
                    const meta = STATUS_META[application.status];
                    const StatusIcon = meta.Icon;
                    const appliedDate = formatDate(application.createdAt);

                    return (
                      <Card key={application.id}>
                        <CardContent className="p-4">
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-2">
                                <StatusIcon className={`size-5 shrink-0 ${meta.iconColor}`} />
                                <h3 className="font-bold text-gray-900 dark:text-white truncate">
                                  {application.program?.name || 'Program unavailable'}
                                </h3>
                              </div>
                              {application.program?.description && (
                                <p className="text-sm text-muted-foreground mb-3 line-clamp-2">
                                  {application.program.description}
                                </p>
                              )}
                              <div className="flex items-center gap-2 mb-3">
                                <Badge variant="outline" className={`py-0.5 px-2 ${meta.badgeClass}`}>
                                  {meta.label}
                                </Badge>
                              </div>
                              {appliedDate && (
                                <p className="text-xs text-muted-foreground">
                                  Applied on {appliedDate}
                                </p>
                              )}
                            </div>

                            <Button
                              variant="outline"
                              onClick={() => openDetailsModal(application)}
                              className="shrink-0 py-2 px-3.5"
                            >
                              View Details
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}

                  {totalPages > 1 && (
                    <div className="flex justify-center mt-6">
                      <PaginationWrapper
                        currentPage={currentPage}
                        totalPages={totalPages}
                        onPageChange={setCurrentPage}
                      />
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </div>

      {/* Details Dialog */}
      <Dialog
        open={detailsDialogOpen}
        onOpenChange={(open) => {
          setDetailsDialogOpen(open);
          if (!open) setSubmittedInfoOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Application details</DialogTitle>
            {selectedApplication && (
              <DialogDescription>
                {`Reference #${selectedApplication.id.slice(0, 8).toUpperCase()}${
                  formatDate(selectedApplication.createdAt)
                    ? ` · Submitted ${formatDate(selectedApplication.createdAt)}`
                    : ''
                }`}
              </DialogDescription>
            )}
          </DialogHeader>

          {selectedApplication && selectedMeta && (() => {
            const HeroIcon = selectedMeta.Icon;
            const isDecided =
              selectedApplication.status === 'approved' ||
              selectedApplication.status === 'completed' ||
              selectedApplication.status === 'rejected';
            const isPending = selectedApplication.status === 'pending';
            const decisionLabel =
              selectedApplication.status === 'rejected'
                ? 'Rejected'
                : selectedApplication.status === 'approved' || selectedApplication.status === 'completed'
                ? 'Approved'
                : 'Awaiting decision';
            const reviewedDate = formatDate(selectedApplication.reviewedAt, true);
            const submittedDate = formatDate(selectedApplication.createdAt, true);

            return (
              <div className="space-y-6">
                {/* 1. Status Section */}
                <div className={`rounded-xl border p-4 flex items-start gap-3 ${selectedMeta.tone}`}>
                  <div className={`size-10 rounded-full shrink-0 flex items-center justify-center ${selectedMeta.iconBg}`}>
                    <HeroIcon className="size-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <p className="text-base font-semibold leading-tight">{selectedMeta.label}</p>
                    <p className="text-sm leading-relaxed opacity-90">{selectedMeta.message}</p>
                  </div>
                </div>

                {/* 2. Program */}
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                    Program
                  </h3>
                  <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                    {selectedApplication.program ? (
                      <>
                        <div className="space-y-1">
                          <p className="font-semibold text-foreground">
                            {selectedApplication.program.name || 'Program unavailable'}
                          </p>
                          {selectedApplication.program.description && (
                            <p className="text-sm text-muted-foreground line-clamp-3">
                              {selectedApplication.program.description}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Calendar className="size-4 shrink-0" aria-hidden="true" />
                          <span>
                            {formatSchedule(
                              selectedApplication.program.start_date,
                              selectedApplication.program.end_date
                            )}
                          </span>
                        </div>
                        {selectedApplication.enrollmentStatus && (
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/60">
                            <span className="text-xs font-medium text-muted-foreground">Enrollment</span>
                            <Badge variant="secondary" className="py-0.5 px-2 text-xs">
                              {capitalize(selectedApplication.enrollmentStatus)}
                            </Badge>
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Program details aren&apos;t available for this application.
                      </p>
                    )}
                  </div>
                </div>

                {/* 3. Timeline */}
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                    Timeline
                  </h3>
                  <ol className="space-y-0">
                    <li className="flex gap-3">
                      <div className="flex flex-col items-center">
                        <span className="mt-1 size-3 rounded-full bg-primary shrink-0" />
                        <span className="w-0.5 flex-1 bg-border my-1" />
                      </div>
                      <div className="pb-4 min-w-0">
                        <p className="text-sm font-medium text-foreground">Submitted</p>
                        <p className="text-xs text-muted-foreground">
                          {submittedDate || 'Date unavailable'}
                        </p>
                      </div>
                    </li>

                    <li className="flex gap-3" aria-current={isPending ? 'step' : undefined}>
                      <div className="flex flex-col items-center">
                        <span
                          className={`mt-1 size-3 rounded-full shrink-0 ${
                            isPending
                              ? 'bg-primary ring-4 ring-primary/20'
                              : isDecided
                              ? 'bg-primary'
                              : 'bg-muted-foreground/30'
                          }`}
                        />
                        <span className="w-0.5 flex-1 bg-border my-1" />
                      </div>
                      <div className="pb-4 min-w-0">
                        <p className="text-sm font-medium text-foreground">Under review</p>
                        <p className="text-xs text-muted-foreground">
                          {isPending ? 'Currently being reviewed by staff' : isDecided ? 'Completed' : 'Pending status check'}
                        </p>
                      </div>
                    </li>

                    <li className="flex gap-3" aria-current={isDecided ? 'step' : undefined}>
                      <div className="flex flex-col items-center">
                        <span
                          className={`mt-1 size-3 rounded-full shrink-0 ${
                            isDecided ? 'bg-primary' : 'bg-muted-foreground/30'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <p className={`text-sm font-medium ${isDecided ? 'text-foreground' : 'text-muted-foreground'}`}>
                          {decisionLabel}
                        </p>
                        {isDecided && reviewedDate && (
                          <p className="text-xs text-muted-foreground">{reviewedDate}</p>
                        )}
                      </div>
                    </li>
                  </ol>
                </div>

                {/* 4. Reason for Rejection */}
                {selectedApplication.status === 'rejected' && (
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                      Reason for rejection
                    </h3>
                    <div className="rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-800 dark:bg-red-950/30">
                      <p className="text-sm text-red-800 dark:text-red-300 leading-relaxed">
                        {selectedApplication.rejectionReason ||
                          'No reason was provided. Contact staff for details.'}
                      </p>
                    </div>
                  </div>
                )}

                {/* 5. Next Steps */}
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                    Next steps
                  </h3>
                  <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-800 dark:bg-blue-950/30">
                    <ul className="text-sm text-blue-800 dark:text-blue-300 list-disc list-inside space-y-1">
                      {selectedMeta.steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* 6. Submitted Information (Collapsible) */}
                {applicantFields.length > 0 && (
                  <div className="rounded-xl border border-border bg-card px-4 py-3">
                    <button
                      type="button"
                      aria-expanded={submittedInfoOpen}
                      aria-controls="submitted-info"
                      onClick={() => setSubmittedInfoOpen((prev) => !prev)}
                      className="flex w-full items-center justify-between gap-2 text-left text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                    >
                      <span>Submitted information</span>
                      <ChevronDown
                        className={`size-4 text-muted-foreground transition-transform duration-200 ${
                          submittedInfoOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    <AnimatePresence initial={false}>
                      {submittedInfoOpen && (
                        <motion.div
                          id="submitted-info"
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{
                            duration: prefersReducedMotion ? 0 : 0.2,
                            ease: [0.23, 1, 0.32, 1],
                          }}
                          className="overflow-hidden"
                        >
                          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 pt-3 border-t border-border/60 mt-3">
                            {applicantFields.map((field) => (
                              <div key={field.label} className="min-w-0">
                                <dt className="text-xs text-muted-foreground">{field.label}</dt>
                                <dd className="text-sm font-medium text-foreground break-words">
                                  {field.value}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}

                {/* Footer */}
                <DialogFooter className="gap-2">
                  <Button
                    variant="outline"
                    onClick={() => setDetailsDialogOpen(false)}
                    className="w-full sm:w-auto py-2.5 px-4"
                  >
                    Close
                  </Button>
                  {selectedApplication.status === 'rejected' && (
                    <Button
                      onClick={() => {
                        setDetailsDialogOpen(false);
                        navigate('/trainee/programs');
                      }}
                      className="w-full sm:w-auto py-2.5 px-4"
                    >
                      Apply Again
                    </Button>
                  )}
                </DialogFooter>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
