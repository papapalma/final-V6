import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import DashboardLayout from '../components/DashboardLayout';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { Skeleton } from '../components/ui/skeleton';
import {
  FileText,
  Search,
  Check,
  X,
  Loader,
  Download,
  User,
  Mail,
  Phone,
  GraduationCap,
  Clock,
  AlertCircle,
  FileCheck,
  LayoutGrid,
  Table as TableIcon,
  Eye,
  ShieldCheck,
  CheckCircle2,
  FileWarning,
} from 'lucide-react';
import { toast } from 'sonner';
import registrationService from '../services/registrationService';
import api from '../services/api';
import { TableSkeleton } from '../components/LoadingSkeletons';
import { PaginationWrapper } from '../components/PaginationWrapper';
import { NotificationBadge, formatBadgeAriaLabel } from '../components/ui/notification-badge';
import FilePreviewModal, { FilePreviewData } from '../components/FilePreviewModal';
import { OcrAdvisoryBadge } from '../components/requirements/OcrAdvisoryBadge';
import { useReviewAlerts } from '../contexts/ReviewAlertsContext';
import logger from '../utils/logger';

type ViewMode = 'card' | 'table';

interface Registration {
  id: string;
  username?: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  program?: {
    id: string;
    name: string;
  };
  registration_status: 'pending' | 'approved' | 'rejected' | 'completed';
  created_at: string;
  registration_rejection_reason?: string | null;
  enrollments?: Array<{
    id: string;
    program_id: string;
    programs?: {
      id: string;
      name: string;
      description?: string;
      start_date: string;
      end_date: string;
      status: string;
    };
  }>;
}

export default function RegistrationsPage() {
  const { ocrByTrainee, resolveOcrAlert, optimisticallyClearTraineeOcrAlerts, refreshAlerts } = useReviewAlerts();
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [ocrReviewOnly, setOcrReviewOnly] = useState(false);
  const [resolvingOcrFileId, setResolvingOcrFileId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const saved = localStorage.getItem('registrationsViewMode');
    return saved === 'table' || saved === 'card' ? saved : 'card';
  });
  const [page, setPage] = useState(1);

  const handleViewModeChange = (mode: ViewMode) => {
    setViewMode(mode);
    localStorage.setItem('registrationsViewMode', mode);
  };
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);

  const [selectedRegistration, setSelectedRegistration] = useState<Registration | null>(null);
  const [requirementFiles, setRequirementFiles] = useState<any[]>([]);
  const [loadingReqs, setLoadingReqs] = useState(false);
  const [previewFile, setPreviewFile] = useState<FilePreviewData | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [viewDetailsOpen, setViewDetailsOpen] = useState(false);
  const [actionDialogOpen, setActionDialogOpen] = useState(false);
  const [actionType, setActionType] = useState<'approve' | 'reject'>('approve');
  const [rejectionReason, setRejectionReason] = useState('');
  const [processing, setProcessing] = useState(false);
  const fetchRequestIdRef = useRef(0);
  const didMountSearchRef = useRef(false);
  const prevStatusFilterRef = useRef(statusFilter);

  // Fetch on mount, immediately on statusFilter change, or 300ms-debounced on searchQuery change.
  // Pagination (page / pageSize) is handled client-side without redundant network calls.
  useEffect(() => {
    const statusChanged = prevStatusFilterRef.current !== statusFilter;
    prevStatusFilterRef.current = statusFilter;

    if (!didMountSearchRef.current) {
      didMountSearchRef.current = true;
      fetchRegistrations({ status: statusFilter, search: searchQuery });
      return;
    }

    const delayMs = statusChanged ? 0 : 300;
    const timer = setTimeout(() => {
      fetchRegistrations({
        status: statusFilter,
        search: searchQuery,
        isSearch: !statusChanged,
      });
    }, delayMs);

    return () => clearTimeout(timer);
  }, [statusFilter, searchQuery]);

  useEffect(() => {
    if (selectedRegistration) {
      loadTraineeRequirements(selectedRegistration.id);
    } else {
      setRequirementFiles([]);
    }
  }, [selectedRegistration]);

  const loadTraineeRequirements = async (traineeId: string) => {
    try {
      setLoadingReqs(true);
      const res: any = await api.get(`/trainees/${traineeId}/requirements`, undefined, {
        headers: { 'X-Skip-Cache': 'true' },
      });
      const files = res?.files || res?.data?.files || res?.data || [];
      setRequirementFiles(Array.isArray(files) ? files : []);
    } catch (err) {
      logger.error('Failed to load trainee requirements', { err });
      setRequirementFiles([]);
    } finally {
      setLoadingReqs(false);
    }
  };

  const handleDownloadRequirement = async (traineeId: string, rf: any) => {
    try {
      setDownloadingFileId(rf.id);
      const downloadUrl = `/trainees/${traineeId}/requirements/${rf.requirement_type}/download?file_id=${encodeURIComponent(rf.id)}`;
      await api.downloadFile(downloadUrl, rf.file_name || `${rf.requirement_type || 'document'}`);
    } catch (err: any) {
      logger.error('Failed to download requirement file', { err, traineeId, fileId: rf.id });
      toast.error(err?.message || 'Failed to download document');
    } finally {
      setDownloadingFileId(null);
    }
  };

  const fetchRegistrations = async (options?: { status?: typeof statusFilter; search?: string; isSearch?: boolean }) => {
    const requestId = ++fetchRequestIdRef.current;
    const activeStatus = options?.status ?? statusFilter;
    const activeSearch = (options?.search ?? searchQuery).trim();

    try {
      if (options?.isSearch) {
        setSearching(true);
      } else {
        setLoading(true);
      }
      const filters: any = {
        status: activeStatus,
      };
      if (activeSearch) {
        filters.search = activeSearch;
      }

      const response = await registrationService.getRegistrations(filters);
      if (requestId !== fetchRequestIdRef.current) {
        return;
      }
      setRegistrations((response as any) || []);
      setTotal(response?.length || 0);
    } catch (error) {
      if (requestId !== fetchRequestIdRef.current) {
        return;
      }
      logger.error('Failed to fetch registrations', { error });
      toast.error(options?.isSearch ? 'Search failed' : 'Failed to load registrations');
    } finally {
      if (requestId === fetchRequestIdRef.current) {
        setLoading(false);
        setSearching(false);
      }
    }
  };

  const handleSearch = (query: string) => {
    setSearchQuery(query);
    setPage(1);
  };

  const handleApprove = async () => {
    if (!selectedRegistration) return;
    setProcessing(true);
    const targetId = selectedRegistration.id;
    try {
      await registrationService.approveRegistration(targetId);
      optimisticallyClearTraineeOcrAlerts(targetId);
      void refreshAlerts();
      toast.success('Registration approved successfully');
      // Optimistically update local registrations list for fluid exit transition
      setRegistrations(prev =>
        statusFilter === 'pending'
          ? prev.filter(r => r.id !== targetId)
          : prev.map(r => r.id === targetId ? { ...r, registration_status: 'approved' as const } : r)
      );
      // Reset all dialog states first
      setSelectedRegistration(null);
      setActionDialogOpen(false);
      setViewDetailsOpen(false);
      // Then refresh the list after a small delay to ensure dialogs close
      setTimeout(() => {
        fetchRegistrations();
      }, 300);
    } catch (error: any) {
      logger.error('Approval failed', { error });
      toast.error(error?.message || 'Failed to approve registration');
    } finally {
      setProcessing(false);
    }
  };

  const handleReject = async () => {
    if (!selectedRegistration || !rejectionReason.trim()) {
      toast.error('Please provide a rejection reason');
      return;
    }
    setProcessing(true);
    const targetId = selectedRegistration.id;
    try {
      await registrationService.rejectRegistration(targetId, rejectionReason);
      optimisticallyClearTraineeOcrAlerts(targetId);
      void refreshAlerts();
      toast.success('Registration rejected');
      // Optimistically update local registrations list for fluid exit transition
      setRegistrations(prev =>
        statusFilter === 'pending'
          ? prev.filter(r => r.id !== targetId)
          : prev.map(r => r.id === targetId ? { ...r, registration_status: 'rejected' as const, registration_rejection_reason: rejectionReason } : r)
      );
      // Reset all dialog states first
      setSelectedRegistration(null);
      setActionDialogOpen(false);
      setViewDetailsOpen(false);
      setRejectionReason('');
      // Then refresh the list after a small delay to ensure dialogs close
      setTimeout(() => {
        fetchRegistrations();
      }, 300);
    } catch (error: any) {
      logger.error('Rejection failed', { error });
      toast.error(error?.message || 'Failed to reject registration');
    } finally {
      setProcessing(false);
    }
  };;

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pending':
        return <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">Pending Review</Badge>;
      case 'approved':
        return <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">Approved</Badge>;
      case 'rejected':
        return <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">Rejected</Badge>;
      case 'completed':
        return <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">Completed</Badge>;
      default:
        return null;
    }
  };

  const registrationsWithOcrAlertsCount = registrations.filter(
    (r) => (ocrByTrainee[r.id] ?? 0) > 0
  ).length;

  const visibleRegistrations = ocrReviewOnly
    ? registrations.filter((r) => (ocrByTrainee[r.id] ?? 0) > 0)
    : registrations;

  const paginatedRegistrations = visibleRegistrations.slice(
    (page - 1) * pageSize,
    page * pageSize
  );

  const modalUnreviewedDocCount = requirementFiles.filter((rf: any) =>
    Boolean(
      rf.ocr_analysis &&
        !rf.ocr_analysis.staff_review &&
        (rf.ocr_analysis.status === 'flagged' || rf.ocr_analysis.status === 'needs_review')
    )
  ).length;

  return (
    <DashboardLayout title="Registration Management">
      <div className="space-y-4 sm:space-y-6">
        {/* Header */}
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-lg sm:text-xl font-bold">
            <FileText className="size-5 sm:size-6 shrink-0" />
            <span className="truncate">Pending Registrations</span>
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Review and approve trainee registration requests
          </p>
        </div>

        {/* Filters */}
        <div className="flex flex-col gap-2 sm:gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by name, email, or username..."
              value={searchQuery}
              onChange={(e) => handleSearch(e.target.value)}
              className="pl-10 h-9 text-sm"
            />
          </div>
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            {(registrationsWithOcrAlertsCount > 0 || ocrReviewOnly) && (
              <Button
                type="button"
                size="sm"
                variant={ocrReviewOnly ? 'destructive' : 'outline'}
                onClick={() => {
                  setOcrReviewOnly((prev) => !prev);
                  setPage(1);
                }}
                aria-pressed={ocrReviewOnly}
                className={`h-9 gap-1.5 py-2 px-3.5 text-xs shrink-0 active:scale-[0.97] transition-[transform,background-color,border-color] duration-150 ${
                  !ocrReviewOnly && registrationsWithOcrAlertsCount > 0
                    ? 'border-red-300 text-red-700 hover:bg-red-50 dark:border-red-900/70 dark:text-red-300 dark:hover:bg-red-950/30'
                    : ''
                }`}
              >
                <FileWarning className="size-3.5" />
                <span>Needs OCR Review</span>
                <NotificationBadge
                  variant="count"
                  count={registrationsWithOcrAlertsCount}
                  size="sm"
                  position="inline"
                  ringClassName={ocrReviewOnly ? 'ring-destructive' : 'ring-background'}
                />
              </Button>
            )}
            <Select value={statusFilter} onValueChange={(value: any) => {
              setStatusFilter(value);
              setPage(1);
            }}>
              <SelectTrigger className="w-full sm:w-40 h-9 text-sm">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Registrations</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="approved">Approved</SelectItem>
                <SelectItem value="rejected">Rejected</SelectItem>
              </SelectContent>
            </Select>

            <div className="hidden sm:flex items-center gap-1 h-9 border border-input rounded-lg p-1 bg-muted/20 shrink-0">
              <Button
                type="button"
                variant={viewMode === 'card' ? 'default' : 'ghost'}
                size="icon"
                onClick={() => handleViewModeChange('card')}
                className="size-7 rounded-md"
                title="Card View"
                aria-label="Card view"
                aria-pressed={viewMode === 'card'}
              >
                <LayoutGrid className="size-4" />
              </Button>
              <Button
                type="button"
                variant={viewMode === 'table' ? 'default' : 'ghost'}
                size="icon"
                onClick={() => handleViewModeChange('table')}
                className="size-7 rounded-md"
                title="Table View"
                aria-label="Table view"
                aria-pressed={viewMode === 'table'}
              >
                <TableIcon className="size-4" />
              </Button>
            </div>
          </div>
        </div>

        {/* Registrations List / Grid */}
        {loading ? (
          <>
            {viewMode === 'table' && (
              <div className="hidden sm:block">
                <TableSkeleton rows={6} />
              </div>
            )}
            <div className={`${viewMode === 'card' ? 'grid' : 'grid sm:hidden'} gap-3 sm:gap-4 md:gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`}>
              {Array.from({ length: 6 }).map((_, i) => (
                <Card key={i}>
                  <CardHeader>
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-4 w-1/2 mt-2" />
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-2/3" />
                  </CardContent>
                </Card>
              ))}
            </div>
          </>
        ) : visibleRegistrations.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-8 sm:py-12 text-center">
              <FileText className="mb-4 size-8 sm:size-12 text-muted-foreground" />
              <p className="text-xs sm:text-sm text-muted-foreground">
                {ocrReviewOnly
                  ? 'No registrations currently have documents needing OCR review'
                  : 'No registrations found'}
              </p>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* Desktop Table View */}
            {viewMode === 'table' && (
              <Card className="hidden sm:block animate-in fade-in-0 duration-200 ease-out">
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Trainee</TableHead>
                        <TableHead>Contact</TableHead>
                        <TableHead>Program</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead className="w-[120px] text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paginatedRegistrations.map((registration) => {
                        const ocrAlertCount = ocrByTrainee[registration.id] ?? 0;
                        return (
                        <TableRow
                          key={registration.id}
                          className={`cursor-pointer hover:bg-muted/50 ${
                            ocrAlertCount > 0 ? 'bg-red-50/25 dark:bg-red-950/15' : ''
                          }`}
                          onClick={() => {
                            setSelectedRegistration(registration);
                            setViewDetailsOpen(true);
                          }}
                        >
                          <TableCell>
                            <div className="min-w-0">
                              <p className="font-medium text-foreground truncate">
                                {registration.first_name} {registration.last_name}
                              </p>
                              {registration.username && (
                                <p className="text-xs text-muted-foreground truncate">
                                  @{registration.username}
                                </p>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="min-w-0">
                              <p className="text-sm truncate max-w-[220px]">{registration.email}</p>
                              {registration.phone && (
                                <p className="text-xs text-muted-foreground">{registration.phone}</p>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <span className="block truncate max-w-[220px]">
                              {registration.program?.name || '—'}
                            </span>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {getStatusBadge(registration.registration_status)}
                              {ocrAlertCount > 0 && (
                                <span
                                  aria-label={formatBadgeAriaLabel(
                                    `${registration.first_name} ${registration.last_name} OCR review`,
                                    ocrAlertCount,
                                    'document needing OCR review',
                                    'documents needing OCR review'
                                  )}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 dark:border-red-900/70 dark:bg-red-950/30 py-0.5 pl-2 pr-1 text-[11px] font-semibold text-red-700 dark:text-red-300"
                                >
                                  <span>OCR Review</span>
                                  <NotificationBadge
                                    variant="count"
                                    count={ocrAlertCount}
                                    size="sm"
                                    position="inline"
                                    ringClassName="ring-red-50 dark:ring-red-950"
                                  />
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {new Date(registration.created_at).toLocaleDateString()}
                          </TableCell>
                          <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-8"
                                title="View details"
                                aria-label="View details"
                                onClick={() => {
                                  setSelectedRegistration(registration);
                                  setViewDetailsOpen(true);
                                }}
                              >
                                <Eye className="size-4" />
                              </Button>
                              {registration.registration_status === 'pending' && (
                                <>
                                  <Button
                                    type="button"
                                    size="icon"
                                    className="size-8"
                                    title="Approve"
                                    aria-label="Approve"
                                    onClick={() => {
                                      setSelectedRegistration(registration);
                                      setActionType('approve');
                                      setActionDialogOpen(true);
                                    }}
                                  >
                                    <Check className="size-4" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="destructive"
                                    size="icon"
                                    className="size-8"
                                    title="Reject"
                                    aria-label="Reject"
                                    onClick={() => {
                                      setSelectedRegistration(registration);
                                      setActionType('reject');
                                      setRejectionReason('');
                                      setActionDialogOpen(true);
                                    }}
                                  >
                                    <X className="size-4" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}

            {/* Card View (Desktop when 'card', always on Mobile) */}
            <div className={`${viewMode === 'card' ? 'grid' : 'grid sm:hidden'} gap-3 sm:gap-4 md:gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`}>
              <AnimatePresence mode="popLayout">
                {paginatedRegistrations.map((registration) => {
                  const ocrAlertCount = ocrByTrainee[registration.id] ?? 0;
                  return (
                  <motion.div
                    layout
                    key={registration.id}
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9, y: -10 }}
                    transition={{ duration: 0.22, ease: "easeOut" }}
                    className="flex flex-col"
                  >
                    <Card
                      className={`group hover:shadow-lg transition-all cursor-pointer flex flex-col h-full ${
                        ocrAlertCount > 0
                          ? 'border-red-300 bg-red-50/20 hover:border-red-400 dark:border-red-900/70 dark:bg-red-950/15'
                          : ''
                      }`}
                      onClick={() => {
                        setSelectedRegistration(registration);
                        setViewDetailsOpen(true);
                      }}
                    >
                      <CardHeader className="pb-3 sm:pb-4">
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div className="flex-1 min-w-0">
                            <CardTitle className="truncate text-sm sm:text-base">
                              {registration.first_name} {registration.last_name}
                            </CardTitle>
                            <CardDescription className="text-xs mt-1">
                              @{registration.username}
                            </CardDescription>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {getStatusBadge(registration.registration_status)}
                          {ocrAlertCount > 0 && (
                            <span
                              aria-label={formatBadgeAriaLabel(
                                `${registration.first_name} ${registration.last_name} OCR review`,
                                ocrAlertCount,
                                'document needing OCR review',
                                'documents needing OCR review'
                              )}
                              className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 dark:border-red-900/70 dark:bg-red-950/30 py-0.5 pl-2.5 pr-1 text-[11px] font-semibold text-red-700 dark:text-red-300"
                            >
                              <span>OCR Review</span>
                              <NotificationBadge
                                variant="count"
                                count={ocrAlertCount}
                                size="sm"
                                position="inline"
                                ringClassName="ring-red-50 dark:ring-red-950"
                              />
                            </span>
                          )}
                        </div>
                      </CardHeader>
                      <CardContent className="flex-1 flex flex-col">
                        <div className="space-y-2 sm:space-y-3 text-xs sm:text-sm flex-1">
                          <div>
                            <p className="text-xs text-muted-foreground">Email</p>
                            <p className="font-medium break-all truncate">{registration.email}</p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">Phone</p>
                            <p className="font-medium">{registration.phone}</p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">Program</p>
                            <p className="font-medium truncate">{registration.program?.name}</p>
                          </div>
                          <div className="pt-2 border-t">
                            <p className="text-xs text-muted-foreground">
                              {new Date(registration.created_at).toLocaleDateString()}
                            </p>
                          </div>
                        </div>

                        {/* Action Buttons */}
                        {registration.registration_status === 'pending' && (
                          <div className="flex gap-2 mt-3 sm:mt-4" onClick={(e) => e.stopPropagation()}>
                            <Button
                              size="sm"
                              className="flex-1 h-8 text-xs sm:h-9 sm:text-sm"
                              onClick={() => {
                                setSelectedRegistration(registration);
                                setActionType('approve');
                                setActionDialogOpen(true);
                              }}
                            >
                              <Check className="size-3 sm:size-4 mr-1" />
                              <span className="hidden xs:inline">Approve</span>
                              <span className="inline xs:hidden">OK</span>
                            </Button>
                            <Button
                              variant="destructive"
                              size="sm"
                              className="flex-1 h-8 text-xs sm:h-9 sm:text-sm"
                              onClick={() => {
                                setSelectedRegistration(registration);
                                setActionType('reject');
                                setRejectionReason('');
                                setActionDialogOpen(true);
                              }}
                            >
                              <X className="size-3 sm:size-4 mr-1" />
                              <span className="hidden xs:inline">Reject</span>
                              <span className="inline xs:hidden">No</span>
                            </Button>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          </>
        )}

        {/* Pagination */}
        {visibleRegistrations.length > pageSize && (
          <PaginationWrapper
            currentPage={page}
            totalPages={Math.ceil(visibleRegistrations.length / pageSize)}
            onPageChange={setPage}
          />
        )}
      </div>

      {/* View Details Dialog */}
      <Dialog open={viewDetailsOpen} onOpenChange={setViewDetailsOpen}>
        <DialogContent
          className="flex max-h-[92vh] w-[94vw] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl border border-border bg-card p-0 shadow-2xl sm:rounded-3xl"
        >
          {selectedRegistration && (
            <>
              {/* Hero Header */}
              <div className="border-b border-border/60 bg-muted/20 px-6 pt-6 pb-4">
                <div className="flex items-start justify-between gap-4 pr-8">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Registration Details
                      </span>
                      {getStatusBadge(selectedRegistration.registration_status)}
                    </div>
                    <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
                      {selectedRegistration.first_name} {selectedRegistration.last_name}
                    </h2>
                    <p className="text-xs sm:text-sm text-muted-foreground flex items-center gap-2 mt-0.5">
                      <span>@{selectedRegistration.username}</span>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <Clock className="size-3" />
                        {new Date(selectedRegistration.created_at).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Scrollable Inset Grouped Content */}
              <div className="flex-1 space-y-4 overflow-y-auto p-6 max-h-[calc(92vh-180px)]">
                {/* Inset Group 1: Personal & Contact Information */}
                <div className="rounded-xl border border-border/70 bg-muted/30 dark:bg-muted/15 p-4 space-y-3.5">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    <User className="size-3.5 text-primary" />
                    <span>Personal & Contact Info</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                    <div>
                      <p className="text-xs text-muted-foreground">Full Name</p>
                      <p className="text-sm font-semibold text-foreground mt-0.5">
                        {selectedRegistration.first_name} {selectedRegistration.last_name}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Username</p>
                      <p className="text-sm font-semibold text-foreground mt-0.5">
                        @{selectedRegistration.username}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Email Address</p>
                      <a
                        href={`mailto:${selectedRegistration.email}`}
                        className="text-sm font-semibold text-primary hover:underline break-all mt-0.5 inline-flex items-center gap-1.5"
                      >
                        <Mail className="size-3.5 shrink-0" />
                        <span>{selectedRegistration.email}</span>
                      </a>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Phone Number</p>
                      <p className="text-sm font-semibold text-foreground mt-0.5 inline-flex items-center gap-1.5">
                        <Phone className="size-3.5 text-muted-foreground shrink-0" />
                        <span>{selectedRegistration.phone || 'None provided'}</span>
                      </p>
                    </div>
                  </div>
                </div>

                {/* Inset Group 2: Program Enrollment */}
                <div className="rounded-xl border border-border/70 bg-muted/30 dark:bg-muted/15 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    <GraduationCap className="size-4 text-primary" />
                    <span>Program Enrollment</span>
                  </div>

                  <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border/60 bg-background/80">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-muted-foreground">Applying for</p>
                      <p className="text-sm font-bold text-foreground capitalize mt-0.5 truncate">
                        {selectedRegistration.program?.name || 'Selected Program'}
                      </p>
                    </div>
                    <Badge variant="outline" className="border-primary/20 bg-primary/10 text-primary text-xs font-medium px-2 py-0.5 shrink-0">
                      Target Course
                    </Badge>
                  </div>
                </div>

                {/* Inset Group 3: Submitted Requirements */}
                <div className="rounded-xl border border-border/70 bg-muted/30 dark:bg-muted/15 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      <FileCheck className="size-3.5 text-primary shrink-0" />
                      <span>Submitted Documents</span>
                      <NotificationBadge
                        variant="count"
                        count={modalUnreviewedDocCount}
                        size="sm"
                        position="inline"
                        ringClassName="ring-muted"
                        ariaLabel={
                          modalUnreviewedDocCount > 0
                            ? formatBadgeAriaLabel(
                                'Submitted documents',
                                modalUnreviewedDocCount,
                                'document needing OCR review',
                                'documents needing OCR review'
                              )
                            : undefined
                        }
                      />
                    </div>
                    <span className="text-xs text-muted-foreground font-medium shrink-0">
                      {requirementFiles.length} file{requirementFiles.length !== 1 ? 's' : ''}
                    </span>
                  </div>

                  {loadingReqs ? (
                    <div className="p-4 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                      <Loader className="size-3.5 animate-spin" />
                      <span>Loading documents...</span>
                    </div>
                  ) : requirementFiles.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/70 bg-background/50 p-6 text-center">
                      <FileText className="size-6 text-muted-foreground/60 mb-1" />
                      <p className="text-xs font-semibold text-foreground">No documents uploaded</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Trainee submitted application without digital attachments.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {requirementFiles.map((rf: any) => {
                        const ocrNeedsReview = Boolean(
                          rf.ocr_analysis &&
                            !rf.ocr_analysis.staff_review &&
                            (rf.ocr_analysis.status === 'flagged' || rf.ocr_analysis.status === 'needs_review')
                        );
                        const ocrReviewed = Boolean(rf.ocr_analysis?.staff_review);
                        const displayFileName = rf.file_name || rf.requirement_type;

                        const reviewActionNode = ocrNeedsReview ? (
                          <button
                            type="button"
                            disabled={resolvingOcrFileId === rf.id}
                            onClick={async () => {
                              setResolvingOcrFileId(rf.id);
                              try {
                                const ok = await resolveOcrAlert(rf.id, 'confirmed');
                                if (ok) {
                                  setRequirementFiles((prev) =>
                                    prev.map((item) =>
                                      item.id === rf.id && item.ocr_analysis
                                        ? {
                                            ...item,
                                            ocr_analysis: {
                                              ...item.ocr_analysis,
                                              staff_review: {
                                                reviewed_by: 'staff',
                                                reviewed_at: new Date().toISOString(),
                                                action: 'confirmed',
                                              },
                                            },
                                          }
                                        : item
                                    )
                                  );
                                  toast.success('OCR document marked as reviewed');
                                } else {
                                  toast.error('Failed to mark OCR document as reviewed');
                                }
                              } finally {
                                setResolvingOcrFileId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50/80 hover:bg-emerald-100 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300 py-1.5 px-3 font-semibold text-xs whitespace-nowrap transition-[transform,background-color] duration-150 ease-out active:scale-[0.97] disabled:opacity-50 cursor-pointer"
                            title="Mark OCR review complete"
                          >
                            <ShieldCheck className="size-3.5 shrink-0" />
                            <span>{resolvingOcrFileId === rf.id ? 'Saving...' : 'Mark Reviewed'}</span>
                          </button>
                        ) : ocrReviewed ? (
                          <motion.span
                            initial={{ opacity: 0, scale: 0.96 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/30 py-0.5 px-2.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 whitespace-nowrap"
                          >
                            <CheckCircle2 className="size-3 shrink-0" />
                            <span>Reviewed</span>
                          </motion.span>
                        ) : undefined;

                        return (
                          <div
                            key={rf.id}
                            className={`rounded-xl border p-4 space-y-3 transition-[border-color,background-color] duration-200 ease-out ${
                              ocrNeedsReview
                                ? 'border-red-300/90 bg-red-50/25 dark:border-red-900/70 dark:bg-red-950/20'
                                : 'border-border/70 bg-background/90'
                            }`}
                          >
                            {/* Tier 1: Document Identity + Primary Actions */}
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <div className="flex items-start gap-3 min-w-0 flex-1">
                                <div className="relative size-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                                  <FileText className="size-4" />
                                  <NotificationBadge
                                    variant="dot"
                                    show={ocrNeedsReview}
                                    position="corner"
                                    ringClassName="ring-card"
                                    ariaLabel={ocrNeedsReview ? 'Needs OCR review' : undefined}
                                  />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p
                                    className="text-sm font-semibold text-foreground break-all line-clamp-1 leading-snug"
                                    title={displayFileName}
                                  >
                                    {displayFileName}
                                  </p>
                                  <p className="text-xs text-muted-foreground capitalize mt-0.5">
                                    {rf.requirement_type?.replace(/_/g, ' ')}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPreviewFile({
                                      file_id: rf.id,
                                      file_path: rf.file_path,
                                      file_name: displayFileName,
                                      requirement_type: rf.requirement_type,
                                      uploaded_at: rf.uploaded_at,
                                      ocr_analysis: rf.ocr_analysis ?? null,
                                    });
                                    setPreviewOpen(true);
                                  }}
                                  className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg border border-border bg-background hover:bg-muted text-foreground font-semibold text-xs whitespace-nowrap transition-[transform,background-color] duration-150 ease-out active:scale-[0.97] cursor-pointer"
                                  title="Preview document"
                                >
                                  <Eye className="size-3.5 shrink-0" />
                                  <span>View</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={downloadingFileId === rf.id}
                                  onClick={() => handleDownloadRequirement(selectedRegistration.id, rf)}
                                  className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary font-semibold text-xs whitespace-nowrap transition-[transform,background-color] duration-150 ease-out active:scale-[0.97] disabled:opacity-50 cursor-pointer"
                                >
                                  <Download className="size-3.5 shrink-0" />
                                  <span>{downloadingFileId === rf.id ? 'Downloading...' : 'Download'}</span>
                                </button>
                              </div>
                            </div>

                            {/* Tier 2 & 3: OCR Status Strip + Review Action + Full-Width Disclosed Diagnostics */}
                            {rf.ocr_analysis && (
                              <div className="border-t border-border/50 pt-3">
                                <OcrAdvisoryBadge
                                  analysis={rf.ocr_analysis}
                                  fullWidth
                                  headerAction={reviewActionNode}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Rejection Reason (if applicable) */}
                {selectedRegistration.registration_status === 'rejected' && selectedRegistration.registration_rejection_reason && (
                  <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-red-800 dark:text-red-300">
                      <AlertCircle className="size-3.5" />
                      <span>Rejection Reason</span>
                    </div>
                    <p className="text-xs sm:text-sm text-red-700 dark:text-red-400">
                      {selectedRegistration.registration_rejection_reason}
                    </p>
                  </div>
                )}
              </div>

              {/* Balanced Action Footer */}
              {selectedRegistration.registration_status === 'pending' && (
                <div className="shrink-0 border-t border-border/60 bg-muted/20 px-6 py-4">
                  <div className="flex flex-col sm:flex-row gap-3 w-full">
                    <Button
                      onClick={() => {
                        setActionType('approve');
                        setActionDialogOpen(true);
                      }}
                      className="flex-1 h-11 rounded-xl text-sm font-semibold shadow-sm transition-all active:scale-[0.98] bg-primary hover:bg-primary/90 text-primary-foreground flex items-center justify-center gap-2"
                    >
                      <Check className="size-4.5 stroke-[2.5]" />
                      <span>Approve Registration</span>
                    </Button>
                    <Button
                      variant="destructive"
                      onClick={() => {
                        setActionType('reject');
                        setRejectionReason('');
                        setActionDialogOpen(true);
                      }}
                      className="flex-1 h-11 rounded-xl text-sm font-semibold shadow-sm transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                    >
                      <X className="size-4.5 stroke-[2.5]" />
                      <span>Reject Registration</span>
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Action Dialog (Approve/Reject) */}
      <Dialog open={actionDialogOpen} onOpenChange={setActionDialogOpen}>
        <DialogContent className="w-[92vw] max-w-sm rounded-2xl border border-border bg-card p-6 shadow-2xl sm:rounded-3xl">
          <DialogHeader className="text-center sm:text-center pb-1">
            <div className={`mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl ${actionType === 'approve'
                ? 'bg-primary/10 text-primary'
                : 'bg-red-500/10 text-red-600 dark:text-red-400'
              }`}>
              {actionType === 'approve' ? <Check className="size-6 stroke-[2.5]" /> : <X className="size-6 stroke-[2.5]" />}
            </div>
            <DialogTitle className="text-lg font-bold">
              {actionType === 'approve' ? 'Approve Registration' : 'Reject Registration'}
            </DialogTitle>
            <DialogDescription className="text-xs sm:text-sm mt-1">
              {selectedRegistration && (
                <>
                  {actionType === 'approve'
                    ? `Are you sure you want to approve ${selectedRegistration.first_name} ${selectedRegistration.last_name}'s registration?`
                    : `Please provide a reason for rejecting ${selectedRegistration.first_name} ${selectedRegistration.last_name}'s registration.`}
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {actionType === 'reject' && (
            <div className="space-y-1.5 my-2">
              <label htmlFor="rejection-reason" className="text-xs font-semibold text-foreground">
                Rejection Reason <span className="text-red-500">*</span>
              </label>
              <textarea
                id="rejection-reason"
                placeholder="Explain why you're rejecting this registration..."
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                className="w-full rounded-xl border border-input bg-background p-3 text-xs sm:text-sm placeholder-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary min-h-24 resize-none transition-shadow"
              />
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 mt-3">
            <Button
              variant="outline"
              onClick={() => setActionDialogOpen(false)}
              disabled={processing}
              className="flex-1 h-10 rounded-xl text-sm font-medium order-2 sm:order-1"
            >
              Cancel
            </Button>
            <Button
              onClick={actionType === 'approve' ? handleApprove : handleReject}
              disabled={processing || (actionType === 'reject' && !rejectionReason.trim())}
              className={`flex-1 h-10 rounded-xl text-sm font-semibold shadow-sm transition-all active:scale-[0.98] order-1 sm:order-2 ${actionType === 'approve'
                  ? 'bg-primary hover:bg-primary/90 text-primary-foreground'
                  : 'bg-red-600 hover:bg-red-700 text-white'
                }`}
            >
              {processing && <Loader className="size-4 mr-2 animate-spin" />}
              {actionType === 'approve' ? 'Confirm Approval' : 'Confirm Rejection'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <FilePreviewModal
        file={previewFile}
        open={previewOpen}
        onOpenChange={(open) => {
          setPreviewOpen(open);
          if (!open) setPreviewFile(null);
        }}
        traineeId={selectedRegistration?.id}
        onOcrReviewed={(fileId) => {
          setRequirementFiles((prev) =>
            prev.map((item) =>
              item.id === fileId && item.ocr_analysis
                ? {
                    ...item,
                    ocr_analysis: {
                      ...item.ocr_analysis,
                      staff_review: {
                        reviewed_by: 'staff',
                        reviewed_at: new Date().toISOString(),
                        action: 'confirmed',
                      },
                    },
                  }
                : item
            )
          );
        }}
      />
    </DashboardLayout>
  );
}
