import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { jobsAPI } from '@/lib/api/jobs';
import { jobTypeError } from '@/lib/api/job-type';
import { queryKeys } from '@/lib/query-client';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Plus, Loader2, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { CreateJobRequest } from '@/lib/types';
import { APIError } from '@/lib/api/client';
import { timeoutMsToSeconds } from '@/lib/api/timeout';
import { QueueNameField } from '@/components/queues/QueueNameField';
import {
  MAX_RETRIES_MAX,
  MAX_RETRIES_MIN,
  PRIORITY_ERROR,
  PRIORITY_MAX,
  PRIORITY_MIN,
  localDateTimeToIso,
  parseMaxRetries,
  parsePriority,
} from './job-form-utils';

interface CreateJobDialogProps {
  trigger?: React.ReactNode;
  defaultQueue?: string;
  onSuccess?: (jobId: string) => void;
  /** Set both to open the dialog from somewhere else on the page as well. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time';
  } catch {
    return 'local time';
  }
}

export function CreateJobDialog({
  trigger,
  defaultQueue,
  onSuccess,
  open: controlledOpen,
  onOpenChange,
}: CreateJobDialogProps) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlledOpen ?? ownOpen;
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  // Form state
  const [queue, setQueue] = useState(defaultQueue || '');
  const [jobType, setJobType] = useState('');
  const [payload, setPayload] = useState('{\n  \n}');
  const [priority, setPriority] = useState('0');
  // Blank = the queue's max_retries (the field is left out of the request), like Timeout.
  const [maxRetries, setMaxRetries] = useState('');
  const [timeoutMs, setTimeoutMs] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [metadata, setMetadata] = useState('');

  const createMutation = useMutation({
    mutationFn: (data: CreateJobRequest) => jobsAPI.create(data),
    onSuccess: (result) => {
      toast.success('Job created', { description: `Job ID: ${result.id.slice(0, 8)}...` });
      queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
      handleOpenChange(false);
      onSuccess?.(result.id);
    },
    onError: (err) => {
      if (err instanceof APIError && err.isQuotaExceeded()) {
        setError(
          `${err.message} Compare plans at spooled.cloud/pricing, then manage billing in Settings.`
        );
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to create job');
    },
  });

  const resetForm = () => {
    setQueue(defaultQueue || '');
    setJobType('');
    setPayload('{\n  \n}');
    setPriority('0');
    setMaxRetries('');
    setTimeoutMs('');
    setScheduledAt('');
    setMetadata('');
    setError(null);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOwnOpen(nextOpen);
    onOpenChange?.(nextOpen);
    if (!nextOpen) resetForm();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Validate required fields
    if (!queue.trim()) {
      setError('Queue is required');
      return;
    }

    // Parse payload JSON (backend accepts any JSON, not only objects)
    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(payload);
    } catch {
      setError('Invalid JSON payload');
      return;
    }
    const typeError = jobTypeError(parsedPayload, jobType.trim());
    if (typeError) {
      setError(typeError);
      return;
    }

    const parsedPriority = priority.trim() === '' ? 0 : parsePriority(priority);
    if (parsedPriority === null) {
      setError(PRIORITY_ERROR);
      return;
    }

    // Parse metadata if provided
    let parsedMetadata: Record<string, string> | undefined;
    if (metadata.trim()) {
      try {
        parsedMetadata = JSON.parse(metadata);
      } catch {
        setError('Invalid JSON metadata');
        return;
      }
    }

    const scheduledAtIso = localDateTimeToIso(scheduledAt);
    if (scheduledAtIso === null) {
      setError('Invalid schedule date');
      return;
    }

    // Blank uses the queue default. A typed timeout must be whole seconds;
    // 1500 ms used to be sent as timeout_seconds 1.
    let timeout_ms: number | undefined;
    if (timeoutMs.trim() !== '') {
      const ms = Number(timeoutMs.trim());
      try {
        timeoutMsToSeconds(ms);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid timeout');
        return;
      }
      timeout_ms = ms;
    }

    const request: CreateJobRequest = {
      queue: queue.trim(),
      job_type: jobType.trim() || undefined,
      payload: parsedPayload,
      priority: parsedPriority,
      max_retries: parseMaxRetries(maxRetries),
      timeout_ms,
      scheduled_at: scheduledAtIso,
      metadata: parsedMetadata,
    };

    createMutation.mutate(request);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger || (
          <Button size="sm">
            <Plus className="mr-2 h-4 w-4" />
            Create Job
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[600px]">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Create New Job</DialogTitle>
            <DialogDescription>Add a new job to the queue for processing.</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            {error && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {/* Queue Selection */}
            <div className="grid gap-2">
              <Label htmlFor="queue">Queue *</Label>
              <QueueNameField id="queue" value={queue} onChange={setQueue} />
              <p className="text-xs text-muted-foreground">
                Pick an existing queue or type a new name; the queue is created on first use.
              </p>
            </div>

            {/* Job Type */}
            <div className="grid gap-2">
              <Label htmlFor="jobType">Job Type *</Label>
              <Input
                id="jobType"
                placeholder="e.g., send_email, process_payment"
                value={jobType}
                onChange={(e) => setJobType(e.target.value)}
              />
            </div>

            {/* Payload */}
            <div className="grid gap-2">
              <Label htmlFor="payload">Payload (JSON) *</Label>
              <Textarea
                id="payload"
                placeholder='{"key": "value"}'
                value={payload}
                onChange={(e) => setPayload(e.target.value)}
                className="min-h-[120px] font-mono"
              />
            </div>

            {/* Priority & Retries */}
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="priority">Priority</Label>
                <Input
                  id="priority"
                  type="number"
                  min={PRIORITY_MIN}
                  max={PRIORITY_MAX}
                  placeholder="0"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">Higher = processed first</p>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="maxRetries">Max Retries</Label>
                <Input
                  id="maxRetries"
                  type="number"
                  min={MAX_RETRIES_MIN}
                  max={MAX_RETRIES_MAX}
                  placeholder="Default from queue"
                  value={maxRetries}
                  onChange={(e) => setMaxRetries(e.target.value)}
                />
              </div>
            </div>

            {/* Timeout */}
            <div className="grid gap-2">
              <Label htmlFor="timeoutMs">Timeout (ms)</Label>
              <Input
                id="timeoutMs"
                type="number"
                placeholder="Default from queue"
                value={timeoutMs}
                onChange={(e) => setTimeoutMs(e.target.value)}
              />
            </div>

            {/* Scheduled At */}
            <div className="grid gap-2">
              <Label htmlFor="scheduledAt">Schedule For (optional)</Label>
              <Input
                id="scheduledAt"
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">Leave empty to process immediately</p>
              <p className="text-xs text-muted-foreground">
                Entered in your local time ({localTimeZone()}).
              </p>
            </div>

            {/* Metadata */}
            <div className="grid gap-2">
              <Label htmlFor="metadata">Metadata (JSON, optional)</Label>
              <Textarea
                id="metadata"
                placeholder='{"trace_id": "abc123"}'
                value={metadata}
                onChange={(e) => setMetadata(e.target.value)}
                className="min-h-[60px] font-mono"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={createMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Creating...
                </>
              ) : (
                <>
                  <Plus className="mr-2 h-4 w-4" />
                  Create Job
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
