import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshFailed } from '@/components/ui/refresh-failed';
import { useQueryOutcome } from '@/lib/hooks/useQueryOutcome';
import { webhooksAPI, WEBHOOK_MANUAL_RETRY_MAX_ATTEMPTS } from '@/lib/api/webhooks';
import type { Webhook, WebhookDelivery } from '@/lib/api/webhooks';
import { usageAPI } from '@/lib/api/usage';
import { queryKeys } from '@/lib/query-client';
import { formatDateTime, formatRelativeTime } from '@/lib/utils/format';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { CheckCircle, XCircle, Clock, RefreshCw, RotateCw, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';

interface WebhookDeliveriesDialogProps {
  webhook: Webhook;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Backend delivery payload is serde_json::Value. `!payload` hid false/0/"" and Object.keys hid []. */
export function hasJsonPayload(payload: unknown): boolean {
  if (payload === undefined || payload === null) return false;
  return !(
    typeof payload === 'object' &&
    !Array.isArray(payload) &&
    Object.keys(payload as object).length === 0
  );
}

function DeliveryStatusBadge({ status }: { status: WebhookDelivery['status'] }) {
  switch (status) {
    case 'success':
      return (
        <Badge className="border-green-500 bg-green-500/10 text-green-700">
          <CheckCircle className="mr-1 h-3 w-3" />
          Success
        </Badge>
      );
    case 'failed':
      return (
        <Badge variant="destructive">
          <XCircle className="mr-1 h-3 w-3" />
          Failed
        </Badge>
      );
    case 'pending':
      return (
        <Badge variant="outline" className="border-status-warning text-status-warning-foreground">
          <Clock className="mr-1 h-3 w-3" />
          Pending
        </Badge>
      );
    default:
      return null;
  }
}

export function WebhookDeliveriesDialog({
  webhook,
  open,
  onOpenChange,
}: WebhookDeliveriesDialogProps) {
  const queryClient = useQueryClient();
  const {
    data: deliveries,
    isLoading: isPendingLoad,
    error,
    refetch,
    errorUpdateCount,
  } = useQuery({
    queryKey: queryKeys.webhooks.deliveries(webhook.id),
    queryFn: ({ signal }) => webhooksAPI.getDeliveries(webhook.id, { signal }),
    enabled: open,
    // A pending delivery is waiting for its answer or its next attempt; a failed one with an
    // attempt planned changes by itself too, though later.
    refetchInterval: (query) => {
      const rows = query.state.data;
      if (rows?.some((delivery) => delivery.status === 'pending')) return 5000;
      return rows?.some((delivery) => delivery.next_attempt_at) ? 30000 : false;
    },
  });
  const { loadError, refreshError, isLoading } = useQueryOutcome({
    data: deliveries,
    error,
    isLoading: isPendingLoad,
    errorUpdateCount,
  });

  // A manual retry is one real request to the endpoint: HTTP 200 only says it was attempted,
  // `success` says whether the endpoint took it. Refused retries (400: already delivered, or
  // out of attempts) come back as errors with the reason in the message.
  const retryMutation = useMutation({
    mutationFn: (deliveryId: string) => webhooksAPI.retryDelivery(webhook.id, deliveryId),
    onSuccess: (result) => {
      if (result.success) {
        toast.success('Delivery retried', { description: result.message });
      } else {
        toast.error('The endpoint did not accept the retry', { description: result.message });
      }
      // The delivery row, and the webhook's failure count and last status, have changed.
      queryClient.invalidateQueries({ queryKey: queryKeys.webhooks.all });
    },
    onError: (err) => {
      toast.error('Could not retry the delivery', {
        description: err instanceof Error ? err.message : 'An error occurred',
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.webhooks.deliveries(webhook.id) });
    },
  });

  // Delivery rows are swept once they pass the plan's history retention window, so the plan
  // limits decide how far back this view can reach.
  const { data: usage } = useQuery({
    queryKey: queryKeys.usage.current(),
    queryFn: ({ signal }) => usageAPI.getUsage({ signal }),
    enabled: open,
    staleTime: 5 * 60 * 1000,
  });
  const retentionDays = usage?.limits.history_retention_days ?? null;
  const retentionLabel =
    retentionDays === null ? null : retentionDays === 1 ? '24 hours' : `${retentionDays} days`;
  const retentionWindow = retentionLabel === null ? null : `the last ${retentionLabel}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[700px]">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-3 pr-6">
            <div className="min-w-0 flex-1 basis-60">
              <DialogTitle>Delivery History</DialogTitle>
              <DialogDescription>
                {retentionWindow
                  ? `Deliveries to "${webhook.name}" from ${retentionWindow} — older entries are removed automatically.`
                  : `Deliveries to "${webhook.name}" from your plan’s retention window — older entries are removed automatically.`}
              </DialogDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Refresh
            </Button>
          </div>
        </DialogHeader>

        <div className="stack-y-4 py-4">
          <RefreshFailed error={refreshError} />
          {isLoading ? (
            <div className="stack-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-20 w-full" />
              ))}
            </div>
          ) : loadError ? (
            <div className="py-8 text-center">
              <AlertTriangle className="mx-auto mb-3 h-12 w-12 text-destructive" />
              <p className="text-destructive">Failed to load deliveries</p>
              <p className="mt-1 text-sm text-muted-foreground">{loadError.message}</p>
            </div>
          ) : !deliveries || deliveries.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground">
              <Clock className="mx-auto mb-3 h-12 w-12 opacity-50" />
              {webhook.last_triggered_at ? (
                <>
                  <p className="mb-1 text-lg font-medium">Nothing in the retention window</p>
                  <p className="text-sm">
                    This webhook was last triggered {formatRelativeTime(webhook.last_triggered_at)},
                    but no delivery falls inside {retentionWindow ?? 'your plan’s retention window'}
                    . Older records have already been removed.
                  </p>
                </>
              ) : (
                <>
                  <p className="mb-1 text-lg font-medium">No deliveries yet</p>
                  <p className="text-sm">
                    Deliveries will appear here when the webhook is triggered
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="stack-y-3">
              {deliveries.map((delivery) => (
                <Card key={delivery.id}>
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="mb-2 flex flex-wrap items-center gap-3">
                          <DeliveryStatusBadge status={delivery.status} />
                          <Badge variant="outline" className="text-xs">
                            {delivery.event}
                          </Badge>
                          {delivery.status_code && (
                            <span className="text-xs text-muted-foreground">
                              HTTP {delivery.status_code}
                            </span>
                          )}
                          {delivery.status === 'failed' && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="ml-auto h-7"
                              onClick={() => retryMutation.mutate(delivery.id)}
                              disabled={
                                retryMutation.isPending ||
                                delivery.attempts >= WEBHOOK_MANUAL_RETRY_MAX_ATTEMPTS
                              }
                              title={
                                delivery.attempts >= WEBHOOK_MANUAL_RETRY_MAX_ATTEMPTS
                                  ? `This delivery already made ${WEBHOOK_MANUAL_RETRY_MAX_ATTEMPTS} attempts, the most a manual retry allows`
                                  : 'Send this delivery to the endpoint again'
                              }
                            >
                              <RotateCw
                                className={`mr-1 h-3 w-3 ${
                                  retryMutation.isPending && retryMutation.variables === delivery.id
                                    ? 'animate-spin'
                                    : ''
                                }`}
                              />
                              {retryMutation.isPending && retryMutation.variables === delivery.id
                                ? 'Retrying...'
                                : 'Retry'}
                            </Button>
                          )}
                        </div>

                        <div className="stack-y-1 text-xs text-muted-foreground">
                          <p>Created: {formatRelativeTime(delivery.created_at)}</p>
                          {delivery.delivered_at && (
                            <p>Delivered: {formatRelativeTime(delivery.delivered_at)}</p>
                          )}
                          {delivery.next_attempt_at && (
                            <p>
                              Next attempt:{' '}
                              <time
                                dateTime={delivery.next_attempt_at}
                                title={formatDateTime(delivery.next_attempt_at)}
                              >
                                {new Date(delivery.next_attempt_at).getTime() <= Date.now()
                                  ? 'due now'
                                  : formatRelativeTime(delivery.next_attempt_at)}
                              </time>
                            </p>
                          )}
                          <p title="Retry attempts made for this one delivery. The webhook's failure count tracks whole deliveries, not attempts.">
                            Attempts: {delivery.attempts}
                          </p>
                        </div>

                        {delivery.error && (
                          <div className="mt-2 rounded p-2 text-xs text-destructive">
                            <strong>Error:</strong> {delivery.error}
                          </div>
                        )}

                        {delivery.response_body && (
                          <details className="mt-2" open={delivery.status === 'failed'}>
                            <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                              Answer of the endpoint
                            </summary>
                            <pre className="mt-2 max-h-32 overflow-auto rounded bg-muted p-2 text-xs break-words whitespace-pre-wrap">
                              {delivery.response_body}
                            </pre>
                          </details>
                        )}

                        {hasJsonPayload(delivery.payload) && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                              View Payload
                            </summary>
                            <pre className="mt-2 max-h-32 overflow-auto rounded bg-muted p-2 text-xs">
                              {JSON.stringify(delivery.payload, null, 2)}
                            </pre>
                          </details>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
              <p className="pt-1 text-center text-xs text-muted-foreground">
                Showing at most the newest 100 deliveries
                {retentionLabel ? `, kept for ${retentionLabel} on your plan` : ''}. This is a
                rolling window, not a permanent audit log.
              </p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
