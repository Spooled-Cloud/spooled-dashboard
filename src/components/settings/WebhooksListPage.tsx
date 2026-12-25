import { useEffect, useRef, useState } from 'react';
import { ProtectedPage } from '@/components/providers/ProtectedPage';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Note } from '@/components/ui/panel';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshFailed } from '@/components/ui/refresh-failed';
import { useQueryOutcome } from '@/lib/hooks/useQueryOutcome';
import {
  webhooksAPI,
  WEBHOOK_AUTO_DISABLE_THRESHOLD,
  isAutoDisabled,
  webhookFormatLabel,
  webhookUrlForDisplay,
} from '@/lib/api/webhooks';
import type { Webhook } from '@/lib/api/webhooks';
import { APIError } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-client';
import { useAuthStore } from '@/stores/auth';
import { isQueueScopedKey } from '@/lib/utils/key-scope';
import { NeedsUnrestrictedKey } from '@/components/ui/needs-unrestricted-key';
import { formatRelativeTime } from '@/lib/utils/format';
import {
  RefreshCw,
  Trash2,
  Webhook as WebhookIcon,
  Zap,
  CheckCircle,
  XCircle,
  AlertCircle,
  Pencil,
  History,
  ShieldAlert,
  Power,
} from 'lucide-react';
import { toast } from 'sonner';
import { CreateWebhookDialog } from './CreateWebhookDialog';
import { EditWebhookDialog } from './EditWebhookDialog';
import { WebhookDeliveriesDialog } from './WebhookDeliveriesDialog';
import { InboundWebhookLog } from './InboundWebhookLog';

const WEBHOOKS_PATH = '/settings/webhooks';

function WebhookStatusBadge({ webhook }: { webhook: Webhook }) {
  if (isAutoDisabled(webhook)) {
    return (
      <Badge
        variant="outline"
        className="text-status-warning-foreground"
        title={`Spooled disabled this webhook after ${WEBHOOK_AUTO_DISABLE_THRESHOLD} consecutive failed deliveries. It is not receiving events until you re-enable it.${webhook.disabled_reason ? ` ${webhook.disabled_reason}` : ''}`}
      >
        <ShieldAlert className="mr-1 h-3 w-3" />
        Auto-disabled
      </Badge>
    );
  }
  if (!webhook.enabled) {
    return (
      <Badge
        variant="outline"
        className="text-status-offline-foreground"
        title="Turned off manually"
      >
        Disabled
      </Badge>
    );
  }
  if (webhook.last_status === 'failed') {
    return (
      <Badge variant="outline" className="text-status-failed-text">
        <XCircle className="mr-1 h-3 w-3" />
        Failing
      </Badge>
    );
  }
  if (webhook.last_status === 'success') {
    return (
      <Badge variant="outline" className="text-status-completed-foreground">
        <CheckCircle className="mr-1 h-3 w-3" />
        Active
      </Badge>
    );
  }
  if (webhook.last_status === 'auto_disabled') {
    return (
      <Badge
        variant="outline"
        className="border-status-warning text-status-warning-foreground"
        title={`Re-enabled after Spooled disabled it for ${WEBHOOK_AUTO_DISABLE_THRESHOLD} consecutive failed deliveries. The status updates once the next delivery is attempted.`}
      >
        <Power className="mr-1 h-3 w-3" />
        Re-enabled
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="text-status-offline-foreground"
      title="Enabled, but nothing has been delivered yet"
    >
      No deliveries yet
    </Badge>
  );
}

function WebhooksListContent() {
  const queueScoped = isQueueScopedKey(useAuthStore((s) => s.user?.queues));
  return queueScoped ? (
    <div className="stack-y-6">
      <PageHeader
        title="Outgoing Webhooks"
        description="Configure HTTP endpoints to receive notifications when job/queue events occur"
      />
      <NeedsUnrestrictedKey>Webhooks cannot be managed from here.</NeedsUnrestrictedKey>
    </div>
  ) : (
    <WebhooksManager />
  );
}

function WebhooksManager() {
  const queryClient = useQueryClient();
  const [editingWebhook, setEditingWebhook] = useState<Webhook | null>(null);
  const [viewingDeliveries, setViewingDeliveries] = useState<Webhook | null>(null);

  const {
    data: webhooks,
    isLoading: isPendingLoad,
    error,
    refetch,
    errorUpdateCount,
  } = useQuery({
    queryKey: queryKeys.webhooks.list(),
    queryFn: ({ signal }) => webhooksAPI.list({ signal }),
  });
  const { loadError, refreshError, isLoading } = useQueryOutcome({
    data: webhooks,
    error,
    isLoading: isPendingLoad,
    errorUpdateCount,
  });

  // Keep the address a link to the open history: /settings/webhooks?webhook={id}. Only the
  // query changes; the hash (#incoming-webhook-log) stays.
  const syncDeepLink = (id: string | null) => {
    const query = id ? `?webhook=${encodeURIComponent(id)}` : '';
    window.history.replaceState({}, '', `${WEBHOOKS_PATH}${query}${window.location.hash}`);
  };

  const showDeliveries = (webhook: Webhook | null) => {
    setViewingDeliveries(webhook);
    syncDeepLink(webhook?.id ?? null);
  };

  // Deep link: /settings/webhooks/{id} redirects here with ?webhook={id}. Once the list is
  // loaded (once per visit), open that webhook's delivery history, its detail view. An id that
  // is not in the list (deleted, or another organization's) leaves the plain list with a toast.
  const deepLinkHandled = useRef(false);
  useEffect(() => {
    if (!webhooks || deepLinkHandled.current) return;
    deepLinkHandled.current = true;
    const wanted = new URLSearchParams(window.location.search).get('webhook');
    if (!wanted) return;
    const match = webhooks.find((w) => w.id === wanted);
    if (match) {
      setViewingDeliveries(match);
    } else {
      toast.error('Webhook not found', { description: 'It may have been deleted.' });
      window.history.replaceState({}, '', `${WEBHOOKS_PATH}${window.location.hash}`);
    }
  }, [webhooks]);

  const deleteMutation = useMutation({
    mutationFn: (id: string) => webhooksAPI.delete(id),
    onSuccess: () => {
      toast.success('Webhook deleted');
      queryClient.invalidateQueries({ queryKey: queryKeys.webhooks.all });
    },
    onError: (error) => {
      toast.error('Failed to delete webhook', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const testMutation = useMutation({
    mutationFn: (id: string) => webhooksAPI.test(id),
    onSuccess: (result) => {
      if (result.success) {
        toast.success('Webhook test successful!', {
          description: `Status: ${result.status_code}, Response time: ${result.response_time_ms}ms`,
        });
      } else {
        toast.error('Webhook test failed', {
          description: result.error || 'Unknown error',
        });
      }
    },
    onError: (error) => {
      toast.error('Test failed', {
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    },
  });

  const reEnableMutation = useMutation({
    mutationFn: (id: string) => webhooksAPI.update(id, { enabled: true }),
    onSuccess: (webhook) => {
      toast.success('Webhook re-enabled', {
        description: `"${webhook.name}" will receive events again`,
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.webhooks.all });
    },
    onError: (error) => {
      // Re-enabling is charged against the plan webhook cap, so it can be refused outright.
      if (error instanceof APIError && error.isQuotaExceeded()) {
        toast.error('Webhook limit reached', {
          description:
            'Re-enabling counts against your plan’s webhook limit. Delete or disable another webhook, or upgrade your plan, then try again.',
        });
        return;
      }
      toast.error('Failed to re-enable webhook', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const handleTest = (webhook: Webhook) => {
    testMutation.mutate(webhook.id);
  };

  const handleReEnable = (webhook: Webhook) => {
    reEnableMutation.mutate(webhook.id);
  };

  const handleDelete = (webhook: Webhook) => {
    if (confirm(`Delete webhook "${webhook.name}"? This action cannot be undone.`)) {
      deleteMutation.mutate(webhook.id);
    }
  };

  return (
    <div className="stack-y-6">
      <PageHeader
        title="Outgoing Webhooks"
        description="Configure HTTP endpoints to receive notifications when job/queue events occur"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              <RefreshCw className="h-4 w-4" />
              Refresh
            </Button>
            <CreateWebhookDialog
              onSuccess={() => {
                refetch();
              }}
            />
          </>
        }
      />

      <Note>
        Spooled will POST to your configured URLs when events occur (job.completed, queue.paused,
        etc.).
      </Note>

      <RefreshFailed error={refreshError} />

      {/* Webhooks List */}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="stack-y-3 p-4">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-24 w-full" />
              ))}
            </div>
          ) : loadError ? (
            <div className="p-8 text-center">
              <p className="text-destructive">Failed to load webhooks</p>
              <p className="mt-1 text-sm text-muted-foreground">{loadError.message}</p>
            </div>
          ) : !webhooks || webhooks.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">
              <WebhookIcon className="mx-auto mb-3 h-12 w-12 opacity-50" />
              <p className="mb-1 text-lg font-medium">No webhooks configured</p>
              <p className="text-sm">
                Create a webhook to receive HTTP notifications from Spooled when events occur
              </p>
            </div>
          ) : (
            <div className="divide-y">
              {webhooks.map((webhook) => (
                <div key={webhook.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                    <div className="min-w-0 flex-1 basis-72">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold break-all">{webhook.name}</span>
                        <WebhookStatusBadge webhook={webhook} />
                        {webhook.format && (
                          <Badge
                            variant="secondary"
                            className="text-xs"
                            title="What Spooled sends to this endpoint"
                            data-testid={`webhook-format-${webhook.id}`}
                          >
                            {webhookFormatLabel(webhook.format)}
                          </Badge>
                        )}
                        {webhook.failure_count > 0 && (
                          <Badge
                            variant="outline"
                            className="border-status-warning text-status-warning-foreground"
                            title={`Consecutive failed deliveries, counted once per delivery rather than per retry attempt. After ${WEBHOOK_AUTO_DISABLE_THRESHOLD} in a row the webhook can be disabled automatically. A successful delivery resets the count to 0.`}
                          >
                            <AlertCircle className="mr-1 h-3 w-3" />
                            {/* The server waits for a day of failures too, so the count can pass it. */}
                            {webhook.failure_count > WEBHOOK_AUTO_DISABLE_THRESHOLD
                              ? webhook.failure_count
                              : `${webhook.failure_count}/${WEBHOOK_AUTO_DISABLE_THRESHOLD}`}{' '}
                            consecutive failed deliveries
                          </Badge>
                        )}
                      </div>

                      <p className="font-mono text-xs break-all text-muted-foreground">
                        {webhookUrlForDisplay(webhook)}
                      </p>

                      {isAutoDisabled(webhook) && (
                        <div className="mb-3 rounded-md border border-status-warning/40 bg-amber-50 p-3">
                          <div className="flex items-start gap-3">
                            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" />
                            <div className="flex-1">
                              <p className="text-sm font-medium text-status-warning-foreground">
                                {webhook.disabled_reason
                                  ? 'Disabled automatically'
                                  : `Disabled automatically after ${WEBHOOK_AUTO_DISABLE_THRESHOLD} consecutive failed deliveries`}
                              </p>
                              {webhook.disabled_reason && (
                                <p className="mt-1 text-sm break-words text-status-warning-foreground">
                                  Why: {webhook.disabled_reason}
                                </p>
                              )}
                              <p className="mt-1 text-sm text-status-warning-foreground">
                                Spooled stopped sending events to this endpoint. Fix the endpoint,
                                check it with Test, then re-enable it. Re-enabling counts against
                                your plan’s webhook limit, so it can be refused if you are already
                                at the cap.
                              </p>
                              <Button
                                variant="outline"
                                size="sm"
                                className="mt-3 border-status-warning text-status-warning-foreground"
                                onClick={() => handleReEnable(webhook)}
                                disabled={reEnableMutation.isPending}
                              >
                                <Power className="h-4 w-4" />
                                {reEnableMutation.isPending &&
                                reEnableMutation.variables === webhook.id
                                  ? 'Re-enabling...'
                                  : 'Re-enable'}
                              </Button>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Switched off with a reason, but no longer marked as auto-disabled. */}
                      {!webhook.enabled && !isAutoDisabled(webhook) && webhook.disabled_reason && (
                        <p className="mt-1 text-sm break-words text-status-warning-foreground">
                          Why it is off: {webhook.disabled_reason}
                        </p>
                      )}

                      <div className="my-1.5 flex flex-wrap gap-1">
                        {webhook.events.slice(0, 4).map((event) => (
                          <Badge key={event} variant="outline" className="text-xs">
                            {event}
                          </Badge>
                        ))}
                        {webhook.events.length > 4 && (
                          <Badge variant="outline" className="text-xs">
                            +{webhook.events.length - 4} more
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>Created {formatRelativeTime(webhook.created_at)}</span>
                        {webhook.last_triggered_at && (
                          <span>
                            Last triggered {formatRelativeTime(webhook.last_triggered_at)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleTest(webhook)}
                        disabled={testMutation.isPending}
                        title={
                          webhook.enabled
                            ? 'Send a sample payload to this endpoint'
                            : 'Send a sample payload to this endpoint. The webhook stays disabled.'
                        }
                      >
                        <Zap className="h-4 w-4" />
                        Test
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => showDeliveries(webhook)}
                        title="View Delivery History"
                        aria-label={`Delivery history of ${webhook.name}`}
                      >
                        <History className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingWebhook(webhook)}
                        title="Edit Webhook"
                        aria-label={`Edit ${webhook.name}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-status-failed-text"
                        onClick={() => handleDelete(webhook)}
                        disabled={deleteMutation.isPending}
                        title="Delete Webhook"
                        aria-label={`Delete ${webhook.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Incoming webhook log (hidden for queue-scoped keys and for older backends) */}
      <InboundWebhookLog />

      {/* Edit Dialog */}
      {editingWebhook && (
        <EditWebhookDialog
          webhook={editingWebhook}
          open={!!editingWebhook}
          onOpenChange={(open) => !open && setEditingWebhook(null)}
          onSuccess={() => refetch()}
        />
      )}

      {/* Deliveries Dialog */}
      {viewingDeliveries && (
        <WebhookDeliveriesDialog
          webhook={viewingDeliveries}
          open={!!viewingDeliveries}
          onOpenChange={(open) => !open && showDeliveries(null)}
        />
      )}
    </div>
  );
}

export function WebhooksListPage() {
  return (
    <ProtectedPage>
      <WebhooksListContent />
    </ProtectedPage>
  );
}
