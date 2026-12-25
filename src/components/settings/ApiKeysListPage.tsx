import { useState } from 'react';
import { ProtectedPage } from '@/components/providers/ProtectedPage';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Fact, Note } from '@/components/ui/panel';
import { Figure, Figures } from '@/components/ui/figures';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshFailed } from '@/components/ui/refresh-failed';
import { useQueryOutcome } from '@/lib/hooks/useQueryOutcome';
import { API_KEYS_PAGE_SIZE, apiKeysAPI, getApiKeyStatus } from '@/lib/api/api-keys';
import type { APIKey } from '@/lib/api/api-keys';
import { useAuthStore } from '@/stores/auth';
import { isQueueScopedKey } from '@/lib/utils/key-scope';
import { NeedsUnrestrictedKey } from '@/components/ui/needs-unrestricted-key';
import { queryKeys } from '@/lib/query-client';
import { formatRelativeTime } from '@/lib/utils/format';
import { RefreshCw, Trash2, Key, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { CreateApiKeyDialog } from './CreateApiKeyDialog';
import { EditApiKeyDialog } from './EditApiKeyDialog';
import { SESSION_KEY_UNKNOWN_MESSAGE, resolveCurrentKeyId } from './current-session-key';

function ApiKeyStatusBadge({ apiKey }: { apiKey: APIKey }) {
  const status = getApiKeyStatus(apiKey);
  switch (status) {
    case 'active':
      return (
        <Badge variant="outline" className="text-status-completed-foreground">
          Active
        </Badge>
      );
    case 'revoked':
      return (
        <Badge variant="outline" className="text-status-failed-text">
          Revoked
        </Badge>
      );
    case 'expired':
      return (
        <Badge variant="outline" className="text-muted-foreground">
          Expired
        </Badge>
      );
    default:
      return null;
  }
}

function ApiKeysListContent() {
  const queueScoped = isQueueScopedKey(useAuthStore((s) => s.user?.queues));
  return queueScoped ? (
    <div className="stack-y-6">
      <PageHeader title="API Keys" description="Manage API keys for programmatic access" />
      <NeedsUnrestrictedKey>API keys cannot be managed from here.</NeedsUnrestrictedKey>
    </div>
  ) : (
    <ApiKeysManager />
  );
}

function ApiKeysManager() {
  const queryClient = useQueryClient();
  const currentKeyId = useAuthStore((s) => s.user?.api_key_id);
  const [editingKey, setEditingKey] = useState<APIKey | null>(null);
  const [checkingSession, setCheckingSession] = useState(false);

  const {
    data: keyList,
    isLoading: isPendingLoad,
    error,
    refetch,
    errorUpdateCount,
  } = useQuery({
    queryKey: queryKeys.apiKeys.list(),
    queryFn: ({ signal }) => apiKeysAPI.list({ signal }),
  });
  const { loadError, refreshError, isLoading } = useQueryOutcome({
    data: keyList,
    error,
    isLoading: isPendingLoad,
    errorUpdateCount,
  });
  const apiKeys = keyList?.keys;
  // A repeated full page is only the newest 100. Do not call that slice the total.
  const newestOnly = keyList?.newestOnly === true;

  const revokeMutation = useMutation({
    mutationFn: (id: string) => apiKeysAPI.revoke(id),
    onSuccess: () => {
      toast.success('API key revoked', {
        description: 'It stopped working. Edit can switch it back on.',
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.apiKeys.all });
    },
    onError: (error) => {
      toast.error('Failed to revoke API key', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const handleRevoke = async (apiKey: APIKey) => {
    // Revoking the key behind this dashboard session would lock the user out mid-action. If
    // /auth/me did not load, the session key is unknown, and an unknown key must not pass:
    // ask again first, and refuse when it is still unknown.
    setCheckingSession(true);
    let sessionKeyId: string | undefined;
    try {
      sessionKeyId = await resolveCurrentKeyId();
    } finally {
      setCheckingSession(false);
    }
    if (!sessionKeyId) {
      toast.error('Cannot tell which key is your current session', {
        description: SESSION_KEY_UNKNOWN_MESSAGE,
      });
      return;
    }
    if (apiKey.id === sessionKeyId) {
      toast.error('This key is your current session', {
        description: 'Sign out instead, or revoke it from another session.',
      });
      return;
    }
    const message = apiKey.is_system
      ? `Revoke system API key "${apiKey.name}"? This key was created for dashboard sign-in. Revoking it ends dashboard sessions and you will need to sign in again.`
      : `Revoke API key "${apiKey.name}"? Everything that uses it stops working at once. The key can be switched back on later with Edit, by anyone who signs in with an unrestricted key.`;
    if (confirm(message)) {
      revokeMutation.mutate(apiKey.id);
    }
  };

  // An expired key keeps is_active true; its badge says Expired, so it is not counted active.
  const activeKeys = apiKeys?.filter((k) => getApiKeyStatus(k) === 'active').length || 0;

  return (
    <div className="stack-y-6">
      <PageHeader
        title="API Keys"
        description="Manage API keys for programmatic access"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              <RefreshCw className="h-4 w-4" />
              Refresh
            </Button>
            <CreateApiKeyDialog
              onSuccess={() => {
                refetch();
              }}
            />
          </>
        }
      />

      {!isLoading && apiKeys && (
        <Figures className="grid-cols-3">
          <Figure label={newestOnly ? 'Newest keys' : 'Total Keys'} value={apiKeys.length} />
          <Figure label={newestOnly ? 'Active shown' : 'Active'} value={activeKeys} />
          <Figure
            label={newestOnly ? 'Revoked/Expired shown' : 'Revoked/Expired'}
            value={apiKeys.length - activeKeys}
          />
        </Figures>
      )}

      {newestOnly && (
        <p role="status" className="text-sm text-status-warning-foreground">
          Only the newest {API_KEYS_PAGE_SIZE} are shown.
        </p>
      )}

      <Note>
        API keys are only shown once when created. Store them securely and never expose them in
        client-side code or version control.
      </Note>

      <RefreshFailed error={refreshError} />

      {/* API Keys List */}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="stack-y-3 p-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-20 w-full" />
              ))}
            </div>
          ) : loadError ? (
            <div className="p-8 text-center">
              <p className="text-destructive">Failed to load API keys</p>
              <p className="mt-1 text-sm text-muted-foreground">{loadError.message}</p>
            </div>
          ) : !apiKeys || apiKeys.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">
              <Key className="mx-auto mb-3 h-12 w-12 opacity-50" />
              <p className="mb-1 text-lg font-medium">No API keys found</p>
              <p className="text-sm">Create your first API key to enable programmatic access</p>
            </div>
          ) : (
            <div className="divide-y">
              {apiKeys.map((apiKey) => (
                <div key={apiKey.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                    <div className="min-w-0 flex-1 basis-72">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold break-all">{apiKey.name}</span>
                        <ApiKeyStatusBadge apiKey={apiKey} />
                        {currentKeyId === apiKey.id && (
                          <Badge variant="outline" title="The key behind this dashboard session">
                            Current session
                          </Badge>
                        )}
                        {apiKey.is_system && (
                          <Badge
                            variant="secondary"
                            title="Created for dashboard sign-in; does not count toward your key limit"
                          >
                            System
                          </Badge>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                        <Fact label="Queue Access">
                          <span className="flex flex-wrap gap-1">
                            {/* No queues means every queue (the create dialog's "leave empty") */}
                            {apiKey.queues.length === 0 && (
                              <Badge variant="outline" className="font-mono text-xs">
                                all queues
                              </Badge>
                            )}
                            {apiKey.queues.slice(0, 3).map((queue) => (
                              <Badge key={queue} variant="outline" className="font-mono text-xs">
                                {queue === '*' ? 'all queues' : queue}
                              </Badge>
                            ))}
                            {apiKey.queues.length > 3 && (
                              <Badge variant="outline" className="text-xs">
                                +{apiKey.queues.length - 3} more
                              </Badge>
                            )}
                          </span>
                        </Fact>
                        {apiKey.rate_limit && (
                          <Fact label="Rate Limit">{apiKey.rate_limit} requests/min</Fact>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                        <span>Created {formatRelativeTime(apiKey.created_at)}</span>
                        {apiKey.last_used && (
                          <span title="Recorded at most once every 5 minutes, so a key in active use can look idle for up to 5 minutes.">
                            Last used {formatRelativeTime(apiKey.last_used)} (updated at most every
                            5 min)
                          </span>
                        )}
                        {apiKey.expires_at && (
                          <span>Expires {formatRelativeTime(apiKey.expires_at)}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingKey(apiKey)}
                        title="Rename this key or switch it on or off"
                      >
                        <Pencil className="h-4 w-4" />
                        Edit
                      </Button>
                      {apiKey.is_active && (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => handleRevoke(apiKey)}
                          disabled={
                            revokeMutation.isPending ||
                            checkingSession ||
                            currentKeyId === apiKey.id
                          }
                          title={
                            currentKeyId === apiKey.id
                              ? 'This key is your current dashboard session'
                              : undefined
                          }
                        >
                          <Trash2 className="h-4 w-4" />
                          Revoke
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Edit Dialog */}
      {editingKey && (
        <EditApiKeyDialog
          apiKey={editingKey}
          open={!!editingKey}
          onOpenChange={(open) => !open && setEditingKey(null)}
          isCurrentSession={currentKeyId === editingKey.id}
        />
      )}
    </div>
  );
}

export function ApiKeysListPage() {
  return (
    <ProtectedPage>
      <ApiKeysListContent />
    </ProtectedPage>
  );
}
