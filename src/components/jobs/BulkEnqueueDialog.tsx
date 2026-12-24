import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { jobsAPI } from '@/lib/api/jobs';
import type { BulkEnqueueRequest, BulkEnqueueResponse } from '@/lib/api/jobs';
import { queryKeys } from '@/lib/query-client';
import { toast } from 'sonner';
import { Layers, AlertCircle, Loader2 } from 'lucide-react';
import {
  MAX_RETRIES_MAX,
  MAX_RETRIES_MIN,
  PRIORITY_ERROR,
  PRIORITY_MAX,
  PRIORITY_MIN,
  parseMaxRetries,
  parsePriority,
} from './job-form-utils';

interface BulkEnqueueDialogProps {
  onSuccess?: (result: { success_count: number; failure_count: number }) => void;
}

/** "3 jobs added, 2 already existed": a job with a known idempotency key is not added again. */
function describeAdded(result: BulkEnqueueResponse): string {
  const existed = result.succeeded.filter((job) => !job.created).length;
  const added = `${result.success_count - existed} job(s) added to queue`;
  return existed > 0 ? `${added}, ${existed} already existed (same idempotency key)` : added;
}

/** Backend BulkJobItem.payload is serde_json::Value; only the key is required. */
export function jobHasRequiredPayload(job: unknown): boolean {
  return typeof job === 'object' && job !== null && 'payload' in job;
}

export function BulkEnqueueDialog({ onSuccess }: BulkEnqueueDialogProps) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [queueName, setQueueName] = useState('');
  const [jobsJson, setJobsJson] = useState(
    '[\n  { "payload": { "key": "value" } },\n  { "payload": { "key": "value2" } }\n]'
  );
  const [defaultPriority, setDefaultPriority] = useState('0');
  // Blank = the queue's max_retries: default_max_retries is left out of the request.
  const [defaultMaxRetries, setDefaultMaxRetries] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<BulkEnqueueResponse | null>(null);

  const bulkMutation = useMutation({
    mutationFn: (data: BulkEnqueueRequest) => jobsAPI.bulkEnqueue(data),
    onSuccess: (data, request) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
      if (data.failure_count === 0) {
        toast.success('Jobs enqueued successfully', { description: describeAdded(data) });
        // Close at once: with the form still open, a second click sent the whole batch again.
        handleOpenChange(false);
        onSuccess?.(data);
        return;
      }
      // The others are in the queue already. Leave only the failed ones to be sent again.
      setResult(data);
      setJobsJson(
        JSON.stringify(
          data.failed.map((failure) => request.jobs[failure.index]),
          null,
          2
        )
      );
      toast.warning('Some jobs failed to enqueue', {
        description: `${data.success_count} succeeded, ${data.failure_count} failed`,
      });
    },
    onError: (err) => {
      toast.error('Failed to enqueue jobs', {
        description: err instanceof Error ? err.message : 'An error occurred',
      });
      setError(err instanceof Error ? err.message : 'Failed to enqueue jobs');
    },
  });

  const resetForm = () => {
    setQueueName('');
    setJobsJson('[\n  { "payload": { "key": "value" } },\n  { "payload": { "key": "value2" } }\n]');
    setDefaultPriority('0');
    setDefaultMaxRetries('');
    setError('');
    setResult(null);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) resetForm();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setResult(null);

    if (!queueName.trim()) {
      setError('Queue name is required');
      return;
    }

    const priority = defaultPriority.trim() === '' ? 0 : parsePriority(defaultPriority);
    if (priority === null) {
      setError(PRIORITY_ERROR);
      return;
    }

    let jobs;
    try {
      jobs = JSON.parse(jobsJson);
      if (!Array.isArray(jobs)) {
        throw new Error('Jobs must be an array');
      }
      if (jobs.length === 0) {
        throw new Error('At least one job is required');
      }
      if (jobs.length > 100) {
        throw new Error('Maximum 100 jobs per request');
      }
      for (const job of jobs) {
        if (!jobHasRequiredPayload(job)) {
          throw new Error('Each job must have a payload field');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid JSON');
      return;
    }

    bulkMutation.mutate({
      queue_name: queueName.trim(),
      jobs,
      default_priority: priority,
      default_max_retries: parseMaxRetries(defaultMaxRetries),
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Layers className="mr-2 h-4 w-4" />
          Bulk Enqueue
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>Bulk Enqueue Jobs</DialogTitle>
          <DialogDescription>
            Enqueue multiple jobs at once (up to 100 jobs per request)
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="stack-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {result && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                <p>
                  {describeAdded(result)}. {result.failure_count} of {result.total} failed:
                </p>
                <ul className="my-1 max-h-32 list-disc overflow-y-auto pl-4">
                  {result.failed.map((failure) => (
                    <li key={failure.index}>
                      Job {failure.index + 1}: {failure.error}
                    </li>
                  ))}
                </ul>
                <p>Only the failed jobs are left below. Correct them and enqueue them again.</p>
              </AlertDescription>
            </Alert>
          )}

          <div className="stack-y-2">
            <Label htmlFor="queue">Queue Name *</Label>
            <Input
              id="queue"
              value={queueName}
              onChange={(e) => setQueueName(e.target.value)}
              placeholder="e.g., emails"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="stack-y-2">
              <Label htmlFor="priority">Default Priority</Label>
              <Input
                id="priority"
                type="number"
                min={PRIORITY_MIN}
                max={PRIORITY_MAX}
                value={defaultPriority}
                onChange={(e) => setDefaultPriority(e.target.value)}
              />
            </div>
            <div className="stack-y-2">
              <Label htmlFor="retries">Default Max Retries</Label>
              <Input
                id="retries"
                type="number"
                min={MAX_RETRIES_MIN}
                max={MAX_RETRIES_MAX}
                placeholder="Default from queue"
                value={defaultMaxRetries}
                onChange={(e) => setDefaultMaxRetries(e.target.value)}
              />
            </div>
          </div>

          <div className="stack-y-2">
            <Label htmlFor="jobs">Jobs (JSON Array) *</Label>
            <Textarea
              id="jobs"
              value={jobsJson}
              onChange={(e) => setJobsJson(e.target.value)}
              className="min-h-[200px] font-mono text-sm"
              placeholder='[{ "payload": { ... } }, ...]'
            />
            <p className="text-xs text-muted-foreground">
              Each job object must have a &quot;payload&quot; field (any JSON). Optional: priority,
              idempotency_key, scheduled_at
            </p>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={bulkMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={bulkMutation.isPending}>
              {bulkMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Enqueuing...
                </>
              ) : (
                <>
                  <Layers className="mr-2 h-4 w-4" />
                  Enqueue Jobs
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
