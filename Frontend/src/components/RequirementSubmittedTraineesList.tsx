import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Eye, FileText, FileWarning, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { NotificationBadge } from './ui/notification-badge';
import FilePreviewModal, { FilePreviewData } from './FilePreviewModal';
import { OcrAdvisoryBadge } from './requirements/OcrAdvisoryBadge';
import { useRequirementSubmittedTrainees } from '../hooks/useRequirementSubmittedTrainees';
import { useReviewAlerts } from '../contexts/ReviewAlertsContext';
import { getFileUrl } from '../services/api';
import type { SubmittedTraineeRequirementFile } from '../hooks/useRequirementSubmittedTrainees';

interface RequirementSubmittedTraineesListProps {
  requirementId: string;
  requirementType: string;
}

function isFileOcrUnreviewed(
  record: SubmittedTraineeRequirementFile,
  unreviewedFileIds: ReadonlySet<string>
): boolean {
  const ocr = record.ocr_analysis;
  if (ocr?.staff_review) return false;
  if (unreviewedFileIds.has(record.id)) return true;
  return Boolean(ocr && (ocr.status === 'flagged' || ocr.status === 'needs_review'));
}

export function RequirementSubmittedTraineesList({
  requirementId,
  requirementType,
}: RequirementSubmittedTraineesListProps) {
  const [searchParams] = useSearchParams();
  const { data, isLoading, error, refetch } = useRequirementSubmittedTrainees(requirementId);
  const { unreviewedFileIds, resolveOcrAlert } = useReviewAlerts();
  const [search, setSearch] = useState('');
  const [ocrReviewOnly, setOcrReviewOnly] = useState(
    () => searchParams.get('filter') === 'ocr_review'
  );
  const [resolvingFileId, setResolvingFileId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ file: FilePreviewData; traineeId: string } | null>(null);
  const handledFileIdRef = useRef<string | null>(null);

  const deepLinkFileId = searchParams.get('fileId');
  const filterParam = searchParams.get('filter');

  useEffect(() => {
    if (filterParam === 'ocr_review') {
      setOcrReviewOnly(true);
    }
  }, [filterParam]);

  // Auto-open FilePreviewModal once when deep-linked from Header Bell / SSE toast (?fileId=...)
  useEffect(() => {
    if (!deepLinkFileId || handledFileIdRef.current === deepLinkFileId || isLoading) return;
    const matched = data.find((r) => r.id === deepLinkFileId);
    if (!matched) return;
    handledFileIdRef.current = deepLinkFileId;
    setPreview({
      file: {
        file_id: matched.id,
        file_path: getFileUrl(matched.file_path),
        file_name: matched.file_name,
        requirement_type: requirementType,
        uploaded_at: matched.uploaded_at,
        ocr_analysis: matched.ocr_analysis ?? null,
      },
      traineeId: matched.trainee_id,
    });
  }, [deepLinkFileId, isLoading, data, requirementType]);

  const unreviewedCount = data.filter((r) => isFileOcrUnreviewed(r, unreviewedFileIds)).length;

  const filteredData = data.filter((record) => {
    if (ocrReviewOnly && !isFileOcrUnreviewed(record, unreviewedFileIds)) {
      return false;
    }
    const query = search.toLowerCase().trim();
    return !query || `${record.trainee_name} ${record.trainee_email}`.toLowerCase().includes(query);
  });

  const handleMarkReviewed = async (fileId: string) => {
    setResolvingFileId(fileId);
    try {
      const ok = await resolveOcrAlert(fileId, 'confirmed');
      if (ok) {
        toast.success('OCR document marked as reviewed');
        await refetch();
      } else {
        toast.error('Failed to mark OCR document as reviewed');
      }
    } finally {
      setResolvingFileId(null);
    }
  };

  return (
    <Card id="requirement-submitted-files">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 flex-wrap">
          <CardTitle className="text-lg">Submitted Trainees</CardTitle>
          <NotificationBadge
            variant="count"
            count={unreviewedCount}
            size="sm"
            position="inline"
            ringClassName="ring-card"
          />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {(unreviewedCount > 0 || ocrReviewOnly) && (
            <Button
              type="button"
              variant={ocrReviewOnly ? 'destructive' : 'outline'}
              size="sm"
              onClick={() => setOcrReviewOnly((prev) => !prev)}
              className={`gap-1.5 py-2 px-3.5 text-xs ${
                !ocrReviewOnly && unreviewedCount > 0
                  ? 'border-red-300 text-red-700 hover:bg-red-50 dark:border-red-900/70 dark:text-red-300'
                  : ''
              }`}
            >
              <FileWarning className="size-3.5" />
              <span>Needs OCR Review</span>
              <NotificationBadge
                variant="count"
                count={unreviewedCount}
                size="sm"
                position="inline"
                ringClassName={ocrReviewOnly ? 'ring-destructive' : 'ring-background'}
              />
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isLoading}>
            <RefreshCw className="mr-2 size-4" />
            Refresh
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <Input
          placeholder="Search trainee name or email..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />

        {isLoading ? (
          <p key="loading" className="py-6 text-center text-sm text-muted-foreground">Loading submitted trainees...</p>
        ) : error ? (
          <div key="error" className="req-surface-in py-6 text-center">
            <p className="text-sm text-destructive">{error.message}</p>
            <Button className="mt-3" variant="outline" size="sm" onClick={() => void refetch()}>
              Try Again
            </Button>
          </div>
        ) : filteredData.length === 0 ? (
          <p key="empty" className="req-surface-in py-6 text-center text-sm text-muted-foreground">
            {ocrReviewOnly
              ? 'No submitted documents currently need OCR review.'
              : 'No trainees have submitted this requirement.'}
          </p>
        ) : (
          <div key="list" className="req-surface-in divide-y rounded-lg border overflow-hidden">
            {filteredData.map((record) => {
              const needsOcrReview = isFileOcrUnreviewed(record, unreviewedFileIds);
              const isReviewed = Boolean(record.ocr_analysis?.staff_review);
              return (
                <div
                  key={record.id}
                  className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between ${
                    needsOcrReview
                      ? 'border-l-2 border-l-red-600 bg-red-50/30 dark:bg-red-950/15'
                      : ''
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="relative mt-1 shrink-0">
                      <FileText className="size-4 text-primary" />
                      <NotificationBadge
                        variant="dot"
                        show={needsOcrReview}
                        position="corner"
                        ringClassName="ring-card"
                        ariaLabel={needsOcrReview ? 'Needs OCR review' : undefined}
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <p className="truncate font-medium">{record.trainee_name}</p>
                      <p className="truncate text-sm text-muted-foreground">{record.trainee_email}</p>
                      <p className="truncate text-xs text-muted-foreground">{record.file_name}</p>
                      {record.ocr_analysis && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <OcrAdvisoryBadge analysis={record.ocr_analysis} />
                          {isReviewed && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/30 py-0.5 px-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="size-3" />
                              Reviewed
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {needsOcrReview && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={resolvingFileId === record.id}
                        onClick={() => void handleMarkReviewed(record.id)}
                        className="gap-1.5 py-2 px-3.5 text-xs border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300"
                      >
                        {resolvingFileId === record.id ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="size-3.5" />
                        )}
                        Mark Reviewed
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      className="shrink-0 py-2 px-3.5"
                      onClick={() => setPreview({
                        file: {
                          file_id: record.id,
                          file_path: getFileUrl(record.file_path),
                          file_name: record.file_name,
                          requirement_type: requirementType,
                          uploaded_at: record.uploaded_at,
                          ocr_analysis: record.ocr_analysis ?? null,
                        },
                        traineeId: record.trainee_id,
                      })}
                    >
                      <Eye className="mr-2 size-4" />
                      View File
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <FilePreviewModal
          file={preview?.file || null}
          open={preview !== null}
          onOpenChange={(open) => {
            if (!open) setPreview(null);
          }}
          traineeId={preview?.traineeId}
          onOcrReviewed={() => {
            void refetch();
          }}
        />
      </CardContent>
    </Card>
  );
}
