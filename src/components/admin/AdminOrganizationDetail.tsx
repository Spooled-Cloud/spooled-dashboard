import { useCallback, useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  ArrowLeft,
  Shield,
  AlertTriangle,
  CreditCard,
  Trash2,
  Save,
  Loader2,
  CheckCircle,
  Key,
  Link2,
  Briefcase,
  Plus,
  Copy,
  Check,
  RotateCcw,
  Settings2,
  X,
  InfinityIcon,
} from 'lucide-react';
import {
  adminAPI,
  isAdminAuthenticated,
  type AdminOrganizationDetail as OrgDetail,
  type CreateApiKeyResponse,
  type PlanLimits,
} from '@/lib/api/admin';
import { formatRelativeTime } from '@/lib/utils/format';
import { apiKeyNameError } from '@/lib/api/api-keys';
import { useOneTimeSecret } from '@/lib/hooks/useOneTimeSecret';
import { OneTimeSecretFooter } from '@/components/ui/one-time-secret-footer';
import { DangerConfirmDialog } from '@/components/ui/danger-confirm-dialog';
import {
  invalidLimitKeys,
  mergeCustomLimits,
  type CustomLimits,
  limitToFormValue,
  UNLIMITED,
  UNLIMITED_CAPABLE_KEYS,
} from '@/lib/utils/custom-limits';

interface Props {
  orgId: string;
}

const CUSTOM_LIMIT_FIELDS = [
  { key: 'max_jobs_per_day', label: 'Max Jobs Per Day' },
  { key: 'max_active_jobs', label: 'Max Active Jobs' },
  { key: 'max_queues', label: 'Max Queues' },
  { key: 'max_workers', label: 'Max Workers' },
  { key: 'max_api_keys', label: 'Max API Keys' },
  { key: 'max_schedules', label: 'Max Schedules' },
  { key: 'max_workflows', label: 'Max Workflows' },
  { key: 'max_webhooks', label: 'Max Webhooks' },
  { key: 'max_payload_size_bytes', label: 'Max Payload Size (bytes)' },
  { key: 'rate_limit_requests_per_second', label: 'Rate Limit (req/s)' },
  { key: 'rate_limit_burst', label: 'Rate Limit Burst' },
  { key: 'job_retention_days', label: 'Job Retention (days)' },
  { key: 'history_retention_days', label: 'History Retention (days)' },
] as const;

export function AdminOrganizationDetail({ orgId }: Props) {
  const [org, setOrg] = useState<OrgDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedPlan, setSelectedPlan] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // API Key creation state
  const [apiKeyDialogOpen, setApiKeyDialogOpen] = useState(false);
  const [newApiKeyName, setNewApiKeyName] = useState('');
  const [creatingApiKey, setCreatingApiKey] = useState(false);
  const [createdApiKey, setCreatedApiKey] = useState<CreateApiKeyResponse | null>(null);
  const [apiKeyError, setApiKeyError] = useState('');

  // Usage reset state
  const [isResettingUsage, setIsResettingUsage] = useState(false);
  const [usageResetSuccess, setUsageResetSuccess] = useState(false);

  // Custom limits state
  const [customLimitsOpen, setCustomLimitsOpen] = useState(false);
  const [editingLimits, setEditingLimits] = useState<Record<string, string>>({});
  const [initialLimits, setInitialLimits] = useState<Record<string, string>>({});
  const [savingLimits, setSavingLimits] = useState(false);
  const [limitsSuccess, setLimitsSuccess] = useState(false);
  const [limitsError, setLimitsError] = useState('');
  const [planDefaults, setPlanDefaults] = useState<PlanLimits[]>([]);

  // Stripe linking state (admin-only)
  const [stripeLinkOpen, setStripeLinkOpen] = useState(false);
  const [stripeCustomerId, setStripeCustomerId] = useState('');
  const [stripeSubscriptionId, setStripeSubscriptionId] = useState('');
  const [savingStripeLink, setSavingStripeLink] = useState(false);
  const [stripeError, setStripeError] = useState('');
  const [stripeResult, setStripeResult] = useState('');

  // Deleting for good
  const [hardDeleteOpen, setHardDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadOrganization = useCallback(async (): Promise<OrgDetail | null> => {
    setError('');
    try {
      const data = await adminAPI.getOrganization(orgId);
      setOrg(data);
      setSelectedPlan(data.plan_tier);
      setStripeCustomerId(data.stripe_customer_id ?? '');
      setStripeSubscriptionId(data.stripe_subscription_id ?? '');
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load organization');
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [orgId]);

  const handleStripeOpenChange = (open: boolean) => {
    if (savingStripeLink) return;
    setStripeLinkOpen(open);
    setStripeError('');
    setStripeCustomerId(org?.stripe_customer_id ?? '');
    setStripeSubscriptionId(org?.stripe_subscription_id ?? '');
  };

  const updateStripeLink = async (link: {
    stripe_customer_id: string | null;
    stripe_subscription_id?: string | null;
  }) => {
    setSavingStripeLink(true);
    setStripeError('');
    setStripeResult('');
    try {
      await adminAPI.updateOrganization(orgId, link);
      setStripeLinkOpen(false);
      // Reload full org detail (usage, limits, billing fields). Merging the pre-save `org` over
      // it put the stale values back.
      const saved = await loadOrganization();
      if (!saved) return;
      // The server reads the subscription from Stripe, and only logs it when that fails.
      setStripeResult(
        !link.stripe_customer_id
          ? 'Stripe customer unlinked.'
          : !link.stripe_subscription_id
            ? 'Stripe customer linked.'
            : saved.stripe_subscription_status
              ? `Stripe link saved. Subscription status: ${saved.stripe_subscription_status}.`
              : 'Stripe link saved, but there is no subscription status: the server could not read the subscription from Stripe. Check the id and the server log.'
      );
    } catch (err) {
      setStripeError(err instanceof Error ? err.message : 'Failed to update the Stripe link');
    } finally {
      setSavingStripeLink(false);
    }
  };

  const handleSaveStripeLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const customer = stripeCustomerId.trim();
    const subscription = stripeSubscriptionId.trim();
    if (!customer || (org?.stripe_subscription_id && !subscription)) {
      setStripeError('An empty field changes nothing. To remove the link, use Unlink.');
      return;
    }
    await updateStripeLink({
      stripe_customer_id: customer,
      stripe_subscription_id: subscription || undefined,
    });
  };

  useEffect(() => {
    if (!isAdminAuthenticated()) {
      window.location.href = '/admin/login';
      return;
    }
    loadOrganization();
  }, [loadOrganization]);

  const handleSavePlan = async () => {
    if (!org || selectedPlan === org.plan_tier) return;

    setIsSaving(true);
    setSaveSuccess(false);
    setError('');
    try {
      await adminAPI.updateOrganization(orgId, { plan_tier: selectedPlan });
      // The plan decides the limits and usage meters: reload them instead of patching the tier.
      await loadOrganization();
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update plan');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (hardDelete: boolean) => {
    setIsDeleting(true);
    setError('');
    try {
      await adminAPI.deleteOrganization(orgId, hardDelete);
      window.location.href = '/admin/organizations';
    } catch (err) {
      // Close the dialog so that the reason is readable on the page.
      setHardDeleteOpen(false);
      setError(err instanceof Error ? err.message : 'Failed to delete organization');
      setIsDeleting(false);
    }
  };

  const handleApiKeyOpenChange = (open: boolean) => {
    // The key is made whatever happens to the dialog: stay open to show it.
    if (!open && creatingApiKey) return;
    setApiKeyDialogOpen(open);
    setNewApiKeyName('');
    setCreatedApiKey(null);
    setApiKeyError('');
  };
  const secret = useOneTimeSecret(createdApiKey?.key, () => handleApiKeyOpenChange(false));

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newApiKeyName.trim();
    const nameError = apiKeyNameError(name);
    setApiKeyError(nameError ?? '');
    if (nameError) return;

    setCreatingApiKey(true);
    try {
      const key = await adminAPI.createApiKey(orgId, { name });
      setCreatedApiKey(key);
      // Reload org to update API key count
      void loadOrganization();
    } catch (err) {
      setApiKeyError(err instanceof Error ? err.message : 'Failed to create API key');
    } finally {
      setCreatingApiKey(false);
    }
  };

  const handleResetUsage = async () => {
    setIsResettingUsage(true);
    setError('');
    try {
      await adminAPI.resetUsage(orgId);
      setUsageResetSuccess(true);
      setTimeout(() => setUsageResetSuccess(false), 3000);
      // Reload to show updated usage
      loadOrganization();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset usage');
    } finally {
      setIsResettingUsage(false);
    }
  };

  const handleOpenCustomLimits = () => {
    if (!org) return;
    // Initialize editing limits from current custom_limits or empty
    const current = org.custom_limits || {};
    const limits: Record<string, string> = {};
    for (const { key } of CUSTOM_LIMIT_FIELDS) {
      limits[key] = limitToFormValue(key, (current as Record<string, unknown>)[key]);
    }
    setEditingLimits(limits);
    setInitialLimits(limits);
    setLimitsError('');
    setCustomLimitsOpen(true);
    if (planDefaults.length === 0) {
      // For the placeholders only: the organization's own limits have its overrides in them.
      adminAPI.getPlans().then(setPlanDefaults, () => {});
    }
  };

  const saveLimits = async (limits: CustomLimits | null) => {
    setSavingLimits(true);
    setLimitsError('');
    try {
      await adminAPI.updateOrganization(orgId, { custom_limits: limits });
      setLimitsSuccess(true);
      setTimeout(() => setLimitsSuccess(false), 3000);
      setCustomLimitsOpen(false);
      void loadOrganization();
    } catch (err) {
      setLimitsError(err instanceof Error ? err.message : 'Failed to update custom limits');
    } finally {
      setSavingLimits(false);
    }
  };

  const handleSaveCustomLimits = async () => {
    if (!org) return;
    const invalid = invalidLimitKeys(initialLimits, editingLimits);
    if (invalid.length > 0) {
      const labels = CUSTOM_LIMIT_FIELDS.filter(({ key }) => invalid.includes(key)).map(
        ({ label }) => label
      );
      setLimitsError(`Only whole numbers from 0 up are possible: ${labels.join(', ')}.`);
      return;
    }
    // Start from the org's existing overrides and change only the keys that were edited,
    // so keys the form does not show (or explicit nulls) are not dropped on save.
    await saveLimits(mergeCustomLimits(org.custom_limits, initialLimits, editingLimits));
  };

  if (isLoading) {
    return (
      <div className="stack-y-6 p-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }

  if (error && !org) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center p-6">
        <Card className="w-full max-w-md border-destructive">
          <CardContent className="pt-6 text-center">
            <AlertTriangle className="mx-auto mb-4 h-12 w-12 text-destructive" />
            <h2 className="text-lg font-semibold">Error Loading Organization</h2>
            <p className="mt-2 text-sm text-muted-foreground">{error}</p>
            <Button onClick={loadOrganization} className="mt-4">
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!org) return null;

  const isDeleted = org.plan_tier === 'deleted';
  const defaults = planDefaults.find((plan) => plan.tier === org.plan_tier);
  const usage = org.usage_info.usage;
  const stillRunning = [
    [usage.active_jobs.current, 'active jobs'],
    [usage.workers.current, 'workers'],
    [usage.schedules.current, 'schedules'],
  ]
    .filter(([count]) => Number(count) > 0)
    .map(([count, what]) => `${count} ${what}`)
    .join(', ');
  const warnings = org.usage_info.warnings;

  return (
    <div className="stack-y-6 p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <a href="/admin/organizations" aria-label="Back to organizations">
              <ArrowLeft className="h-4 w-4" />
            </a>
          </Button>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{org.name}</h1>
            <p className="text-muted-foreground">{org.slug}</p>
          </div>
        </div>
        <Badge variant="outline" className="border-status-warning text-status-warning-foreground">
          <Shield className="mr-1 h-3 w-3" />
          Admin View
        </Badge>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {saveSuccess && (
        <Alert className="border-green-500 bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-200">
          <CheckCircle className="h-4 w-4" />
          <AlertDescription>Plan updated successfully</AlertDescription>
        </Alert>
      )}

      {limitsSuccess && (
        <Alert className="border-green-500 bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-200">
          <CheckCircle className="h-4 w-4" />
          <AlertDescription>Custom limits updated successfully</AlertDescription>
        </Alert>
      )}

      {stripeResult && (
        <Alert>
          <CreditCard className="h-4 w-4" />
          <AlertDescription>{stripeResult}</AlertDescription>
        </Alert>
      )}

      {usageResetSuccess && (
        <Alert className="border-green-500 bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-200">
          <CheckCircle className="h-4 w-4" />
          <AlertDescription>Usage counters reset successfully</AlertDescription>
        </Alert>
      )}

      {/* Warnings */}
      {warnings.length > 0 && (
        <div className="stack-y-2">
          {warnings.map((warning, i) => (
            <Alert
              key={i}
              variant={warning.severity === 'critical' ? 'destructive' : 'default'}
              className={warning.severity === 'warning' ? 'border-amber-500' : ''}
            >
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{warning.message}</AlertDescription>
            </Alert>
          ))}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {/* Organization Info */}
        <Card>
          <CardHeader>
            <CardTitle>Organization Details</CardTitle>
          </CardHeader>
          <CardContent className="stack-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label className="text-muted-foreground">ID</Label>
                <p className="font-mono text-sm break-all">{org.id}</p>
              </div>
              <div>
                <Label className="text-muted-foreground">Slug</Label>
                <p className="font-mono text-sm">{org.slug}</p>
              </div>
              <div>
                <Label className="text-muted-foreground">Billing Email</Label>
                <p className="text-sm break-all">{org.billing_email || 'Not set'}</p>
              </div>
              <div>
                <Label className="text-muted-foreground">Created</Label>
                <p className="text-sm">{formatRelativeTime(org.created_at)}</p>
              </div>
            </div>

            <div className="border-t pt-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Key className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">API Keys:</span>
                  <span className="font-semibold">{org.api_keys_count}</span>
                </div>
                <Dialog
                  open={apiKeyDialogOpen}
                  onOpenChange={(o) => (o ? handleApiKeyOpenChange(true) : secret.requestClose())}
                >
                  <DialogTrigger asChild>
                    <Button variant="outline" size="sm">
                      <Plus className="mr-1 h-3 w-3" />
                      Create Key
                    </Button>
                  </DialogTrigger>
                  <DialogContent onCopy={createdApiKey ? secret.noteCopied : undefined}>
                    {!createdApiKey ? (
                      <>
                        <DialogHeader>
                          <DialogTitle>Create API Key</DialogTitle>
                          <DialogDescription>Create a new API key for {org.name}</DialogDescription>
                        </DialogHeader>
                        <form onSubmit={handleCreateApiKey} className="stack-y-4">
                          <DialogError message={apiKeyError} />
                          <div className="stack-y-2">
                            <Label htmlFor="key_name">Key Name</Label>
                            <Input
                              id="key_name"
                              value={newApiKeyName}
                              onChange={(e) => setNewApiKeyName(e.target.value)}
                              placeholder="Production API Key"
                              required
                              maxLength={100}
                            />
                          </div>
                          <DialogFooter>
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => handleApiKeyOpenChange(false)}
                              disabled={creatingApiKey}
                            >
                              Cancel
                            </Button>
                            <Button type="submit" disabled={creatingApiKey}>
                              {creatingApiKey ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Key className="h-4 w-4" />
                              )}
                              Create Key
                            </Button>
                          </DialogFooter>
                        </form>
                      </>
                    ) : (
                      <>
                        <DialogHeader>
                          <DialogTitle className="flex items-center gap-2 text-status-completed-foreground">
                            <Check className="h-5 w-5" />
                            API Key Created
                          </DialogTitle>
                          <DialogDescription>
                            Copy this key now - it won't be shown again!
                          </DialogDescription>
                        </DialogHeader>
                        <div className="stack-y-4">
                          <Alert className="border-amber-500 bg-amber-50 dark:bg-amber-950/20">
                            <AlertTriangle className="h-4 w-4 text-amber-600" />
                            <AlertDescription className="text-amber-700 dark:text-amber-400">
                              This key will only be shown once. Copy it now!
                            </AlertDescription>
                          </Alert>
                          <div className="flex items-center gap-2">
                            <code className="flex-1 rounded bg-muted px-3 py-2 font-mono text-xs break-all">
                              {createdApiKey.key}
                            </code>
                            <Button
                              variant="outline"
                              size="icon"
                              onClick={secret.copy}
                              aria-label="Copy API key"
                            >
                              {secret.copied ? (
                                <Check className="h-4 w-4 text-green-600" />
                              ) : (
                                <Copy className="h-4 w-4" />
                              )}
                            </Button>
                          </div>
                        </div>
                        <OneTimeSecretFooter secret={secret} />
                      </>
                    )}
                  </DialogContent>
                </Dialog>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <Briefcase className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm text-muted-foreground">Total Jobs Created:</span>
                <span className="font-semibold">{org.total_jobs.toLocaleString()}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Plan Management */}
        <Card>
          <CardHeader>
            <CardTitle>Plan Management</CardTitle>
            <CardDescription>Change the organization's plan tier</CardDescription>
          </CardHeader>
          <CardContent className="stack-y-4">
            {isDeleted && (
              <Alert className="border-amber-500">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>
                  This organization is deleted. Choosing a plan restores it, but its API keys,
                  schedules, webhooks and incoming webhook token stay switched off: create a new
                  key, then switch the others on again.
                </AlertDescription>
              </Alert>
            )}
            <div>
              <Label>Current Plan</Label>
              <div className="mt-1 flex items-center gap-2">
                <Badge
                  variant={
                    org.plan_tier === 'enterprise'
                      ? 'default'
                      : org.plan_tier === 'pro'
                        ? 'secondary'
                        : 'outline'
                  }
                  className="text-base"
                >
                  {org.plan_tier}
                </Badge>
              </div>
            </div>

            <div>
              <Label>Change Plan</Label>
              <div className="mt-1 flex flex-wrap gap-2">
                <Select value={selectedPlan} onValueChange={setSelectedPlan}>
                  <SelectTrigger className="w-48" aria-label="Change plan">
                    <SelectValue placeholder="Choose a plan" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="free">Free</SelectItem>
                    <SelectItem value="starter">Starter</SelectItem>
                    <SelectItem value="pro">Pro</SelectItem>
                    <SelectItem value="enterprise">Enterprise</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  onClick={handleSavePlan}
                  disabled={isSaving || selectedPlan === org.plan_tier}
                >
                  {isSaving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  {isDeleted ? 'Restore' : 'Save'}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Stripe Billing Link */}
        <Card>
          <CardHeader className="stack-y-0 flex flex-row flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 basis-56">
              <CardTitle>Stripe Billing</CardTitle>
              <CardDescription>
                Link an existing Stripe customer/subscription to this organization (useful after DB
                resets).
              </CardDescription>
            </div>
            <Dialog open={stripeLinkOpen} onOpenChange={handleStripeOpenChange}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <Link2 className="h-4 w-4" />
                  Link Stripe
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-xl">
                <DialogHeader>
                  <DialogTitle>Link Stripe to {org.name}</DialogTitle>
                  <DialogDescription>
                    Paste the Stripe <code>cus_...</code> and optional <code>sub_...</code>. The
                    backend will attempt to reconcile plan tier and status from Stripe immediately.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleSaveStripeLink} className="stack-y-4 py-2">
                  <DialogError message={stripeError} />
                  <div className="stack-y-2">
                    <Label htmlFor="stripe_customer_id">Stripe Customer ID</Label>
                    <Input
                      id="stripe_customer_id"
                      placeholder="cus_..."
                      value={stripeCustomerId}
                      onChange={(e) => setStripeCustomerId(e.target.value)}
                    />
                  </div>
                  <div className="stack-y-2">
                    <Label htmlFor="stripe_subscription_id">
                      Stripe Subscription ID (optional)
                    </Label>
                    <Input
                      id="stripe_subscription_id"
                      placeholder="sub_..."
                      value={stripeSubscriptionId}
                      onChange={(e) => setStripeSubscriptionId(e.target.value)}
                    />
                  </div>
                  <DialogFooter className="gap-2 sm:space-x-0">
                    {org.stripe_customer_id && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            className="border-destructive text-destructive sm:mr-auto"
                            disabled={savingStripeLink}
                          >
                            Unlink
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Unlink the Stripe customer?</AlertDialogTitle>
                            <AlertDialogDescription>
                              The organization keeps its plan and loses its billing portal. Nothing
                              is canceled at Stripe: a running subscription is still charged.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() =>
                                updateStripeLink({
                                  stripe_customer_id: null,
                                  stripe_subscription_id: null,
                                })
                              }
                              className="bg-destructive text-destructive-foreground"
                            >
                              Unlink customer
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                    <Button type="submit" disabled={savingStripeLink}>
                      {savingStripeLink ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      Save
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </CardHeader>
          <CardContent className="stack-y-3 text-sm">
            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">stripe_customer_id</span>
                <code className="text-xs break-all">{org.stripe_customer_id ?? '—'}</code>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">stripe_subscription_id</span>
                <code className="text-xs break-all">{org.stripe_subscription_id ?? '—'}</code>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">subscription_status</span>
                <code className="text-xs break-all">{org.stripe_subscription_status ?? '—'}</code>
              </div>
            </div>
            <Alert>
              <AlertDescription>
                If Stripe webhooks were missed during a reset, linking + reconcile repairs the org’s
                billing state so the Billing page and plan tier match Stripe again.
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </div>

      {/* Custom Limits */}
      <Card>
        <CardHeader className="stack-y-0 flex flex-row flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-56">
            <CardTitle>Custom Limits</CardTitle>
            <CardDescription>
              Override plan defaults for this organization. Empty values use plan defaults.
            </CardDescription>
          </div>
          <Dialog open={customLimitsOpen} onOpenChange={setCustomLimitsOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm" onClick={handleOpenCustomLimits}>
                <Settings2 className="h-4 w-4" />
                Edit Limits
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl">
              <DialogHeader>
                <DialogTitle>Custom Limits for {org.name}</DialogTitle>
                <DialogDescription>
                  Override plan defaults. Leave empty to use the {org.plan_tier} plan defaults. Set
                  to 0 to disable a feature, or tick Unlimited to remove a resource cap.
                </DialogDescription>
              </DialogHeader>
              <DialogError message={limitsError} />
              <div className="grid grid-cols-1 gap-4 py-4 sm:grid-cols-2">
                {CUSTOM_LIMIT_FIELDS.map(({ key, label }) => {
                  const canBeUnlimited = UNLIMITED_CAPABLE_KEYS.includes(key);
                  const isUnlimited = editingLimits[key] === UNLIMITED;
                  const planDefault = defaults
                    ? String(defaults[key] ?? 'Unlimited')
                    : 'Plan default';
                  return (
                    <div key={key} className="stack-y-2">
                      <Label htmlFor={key}>{label}</Label>
                      <Input
                        id={key}
                        // Not type="number": that hides what was typed when it is no number.
                        inputMode="numeric"
                        placeholder={isUnlimited ? 'Unlimited' : planDefault}
                        disabled={isUnlimited}
                        value={isUnlimited ? '' : (editingLimits[key] ?? '')}
                        onChange={(e) =>
                          setEditingLimits({ ...editingLimits, [key]: e.target.value })
                        }
                      />
                      {canBeUnlimited && (
                        <label className="flex items-center gap-2 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            aria-label={`${label}: unlimited`}
                            checked={isUnlimited}
                            onChange={(e) =>
                              setEditingLimits({
                                ...editingLimits,
                                [key]: e.target.checked ? UNLIMITED : '',
                              })
                            }
                            className="h-3.5 w-3.5 rounded border-gray-300"
                          />
                          Unlimited
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
              <DialogFooter className="flex-col gap-2 sm:flex-row">
                <Button
                  variant="outline"
                  onClick={() => saveLimits(null)}
                  disabled={savingLimits}
                  className="w-full sm:w-auto"
                >
                  <X className="h-4 w-4" />
                  Reset to Defaults
                </Button>
                <div className="flex flex-1 justify-end gap-2">
                  <Button
                    variant="outline"
                    onClick={() => setCustomLimitsOpen(false)}
                    disabled={savingLimits}
                  >
                    Cancel
                  </Button>
                  <Button onClick={handleSaveCustomLimits} disabled={savingLimits}>
                    {savingLimits ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Save Limits
                  </Button>
                </div>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </CardHeader>
        <CardContent>
          {org.custom_limits && Object.keys(org.custom_limits).length > 0 ? (
            <div className="rounded-lg border p-4">
              <h4 className="mb-3 text-sm font-medium">Active Custom Overrides:</h4>
              <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {Object.entries(org.custom_limits).map(([key, value]) => (
                  <div
                    key={key}
                    className="flex items-center justify-between rounded bg-background px-3 py-2"
                  >
                    <span className="text-muted-foreground">
                      {key.replace(/_/g, ' ').replace(/max /i, '')}
                    </span>
                    <span className="font-mono font-medium">
                      {value === null || value === -1 ? (
                        <InfinityIcon className="h-4 w-4" />
                      ) : (
                        value.toLocaleString()
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle className="h-4 w-4 text-green-500" />
              Using default {org.plan_tier} plan limits
            </div>
          )}
        </CardContent>
      </Card>

      {/* Usage */}
      <Card>
        <CardHeader className="stack-y-0 flex flex-row flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-56">
            <CardTitle>Resource Usage</CardTitle>
            <CardDescription>
              Current usage against {org.usage_info.plan_display_name} plan limits
            </CardDescription>
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="sm" disabled={isResettingUsage}>
                {isResettingUsage ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RotateCcw className="h-4 w-4" />
                )}
                Reset Daily Usage
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Reset Usage Counters?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will reset the daily job counter to 0. This is useful if an organization hit
                  their daily limit and you want to give them more capacity.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={handleResetUsage}>Reset Usage</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </CardHeader>
        <CardContent>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            <UsageBar label="Jobs Today" usage={usage.jobs_today} />
            <UsageBar label="Active Jobs" usage={usage.active_jobs} />
            <UsageBar label="Queues" usage={usage.queues} />
            <UsageBar label="Workers" usage={usage.workers} />
            <UsageBar label="API Keys" usage={usage.api_keys} />
            <UsageBar label="Schedules" usage={usage.schedules} />
            <UsageBar label="Active Workflows" usage={usage.workflows} />
            <UsageBar label="Webhooks" usage={usage.webhooks} />
          </div>
        </CardContent>
      </Card>

      {/* Danger Zone */}
      <Card>
        <CardHeader>
          <CardTitle className="text-status-failed-text">Danger Zone</CardTitle>
          <CardDescription>Irreversible actions</CardDescription>
        </CardHeader>
        <CardContent className="stack-y-4">
          {!isDeleted && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="font-medium">Soft Delete</p>
                <p className="text-sm text-muted-foreground">
                  Mark organization as deleted (plan set to "deleted")
                </p>
              </div>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="danger" disabled={isDeleting}>
                    Soft Delete
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Soft Delete Organization?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will mark the organization as deleted. The data will remain but the
                      organization will be inaccessible.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() => handleDelete(false)}
                      className="bg-destructive text-destructive-foreground"
                    >
                      Soft Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4 first:border-t-0 first:pt-0">
            <div>
              <p className="font-medium">Permanently Delete</p>
              <p className="text-sm text-muted-foreground">
                Delete organization and ALL associated data (jobs, keys, etc.)
              </p>
            </div>
            <Button variant="danger" onClick={() => setHardDeleteOpen(true)} disabled={isDeleting}>
              <Trash2 className="h-4 w-4" />
              Delete Forever
            </Button>
          </div>
        </CardContent>
      </Card>

      <DangerConfirmDialog
        open={hardDeleteOpen}
        onOpenChange={setHardDeleteOpen}
        onConfirm={() => handleDelete(true)}
        title="Permanently delete organization"
        description={
          <>
            This deletes <strong>{org.name}</strong> and everything in it. It cannot be undone.
          </>
        }
        confirmText={org.slug}
        confirmLabel="Delete forever"
        isLoading={isDeleting}
        warnings={[
          'All jobs, queues, workers, schedules, workflows, webhooks and API keys are deleted',
          ...(stillRunning ? [`Still running right now: ${stillRunning}`] : []),
          'A paid subscription is canceled first',
        ]}
      />
    </div>
  );
}

/** Why the action of a dialog failed: inside the dialog, because the page is behind it. */
function DialogError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <Alert variant="destructive">
      <AlertTriangle className="h-4 w-4" />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

interface UsageBarProps {
  label: string;
  usage: {
    current: number;
    limit: number | null;
    percentage: number | null;
    is_disabled: boolean;
  };
}

function UsageBar({ label, usage }: UsageBarProps) {
  if (usage.is_disabled) {
    return (
      <div>
        <div className="mb-1 flex items-center justify-between text-sm">
          <span>{label}</span>
          <Badge variant="outline" className="text-xs">
            Disabled
          </Badge>
        </div>
        <Progress value={0} className="h-2" />
      </div>
    );
  }

  const percentage = usage.percentage ?? 0;
  const isWarning = percentage >= 50 && percentage < 80;
  const isCritical = percentage >= 80;

  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-sm">
        <span>{label}</span>
        <span
          className={
            isCritical
              ? 'text-status-failed-text'
              : isWarning
                ? 'text-status-warning-foreground'
                : 'text-muted-foreground'
          }
        >
          {usage.current} / {usage.limit ?? '∞'}
        </span>
      </div>
      <Progress
        value={Math.min(percentage, 100)}
        className={`h-2 ${
          isCritical ? '[&>div]:bg-red-500' : isWarning ? '[&>div]:bg-amber-500' : ''
        }`}
      />
    </div>
  );
}
