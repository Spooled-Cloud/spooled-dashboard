import { useRef, useState } from 'react';
import { ProtectedPage } from '@/components/providers/ProtectedPage';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useQuery, useMutation } from '@tanstack/react-query';
import { RefreshFailed } from '@/components/ui/refresh-failed';
import { useQueryOutcome } from '@/lib/hooks/useQueryOutcome';
import { billingAPI, getPlanDisplayName, getSubscriptionStatusInfo } from '@/lib/api/billing';
import { useAuthStore } from '@/stores/auth';
import { isQueueScopedKey } from '@/lib/utils/key-scope';
import { NeedsUnrestrictedKey } from '@/components/ui/needs-unrestricted-key';
import { formatRelativeTime } from '@/lib/utils/format';
import { ExternalLink, Loader2, Sparkles, CheckCircle, AlertCircle, Clock } from 'lucide-react';
import { toast } from 'sonner';

const PRICING_URL = 'https://spooled.cloud/pricing';

function PlanBadge({ planTier }: { planTier: string }) {
  const isPaid = planTier !== 'free';

  return (
    <Badge
      className={
        isPaid
          ? 'border-primary bg-transparent text-primary'
          : 'border-muted-foreground bg-muted text-muted-foreground'
      }
    >
      {isPaid && <Sparkles className="mr-1 h-3 w-3" />}
      {getPlanDisplayName(planTier)}
    </Badge>
  );
}

function SubscriptionStatusBadge({ status }: { status: string | null }) {
  const info = getSubscriptionStatusInfo(status);

  const colorClasses = {
    default: 'border-border bg-transparent text-status-unknown-foreground',
    success: 'border-border bg-transparent text-status-completed-foreground',
    warning: 'border-border bg-transparent text-status-warning-foreground',
    destructive: 'border-border bg-transparent text-status-failed-text',
  };

  const icons = {
    default: <Clock className="mr-1 h-3 w-3" />,
    success: <CheckCircle className="mr-1 h-3 w-3" />,
    warning: <AlertCircle className="mr-1 h-3 w-3" />,
    destructive: <AlertCircle className="mr-1 h-3 w-3" />,
  };

  return (
    <Badge className={colorClasses[info.color]}>
      {icons[info.color]}
      {info.label}
    </Badge>
  );
}

/** Subscription states that still run to (and, unless canceling, renew at) the period end. */
const LIVE_SUBSCRIPTION_STATUSES = new Set(['active', 'trialing', 'past_due']);

function getPlanSummary(billing: {
  plan_tier: string;
  has_stripe_customer: boolean;
  stripe_subscription_status: string | null;
}): string {
  if (!billing.has_stripe_customer) {
    if (billing.plan_tier === 'free') {
      return 'This organization is on the free plan. No Stripe billing account is linked yet.';
    }
    return `Plan tier is ${getPlanDisplayName(billing.plan_tier)}. Billing details will appear here after a Stripe account is linked.`;
  }

  // The plan can be set without a subscription, so the plan itself says what it is.
  if (!billing.stripe_subscription_status) {
    return billing.plan_tier === 'free'
      ? 'This organization is on the free plan.'
      : `This organization is on the ${getPlanDisplayName(billing.plan_tier)} plan, without a Stripe subscription.`;
  }

  return getSubscriptionStatusInfo(billing.stripe_subscription_status).description;
}

function BillingContent() {
  const queueScoped = isQueueScopedKey(useAuthStore((s) => s.user?.queues));
  return queueScoped ? (
    <div className="stack-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Billing</h1>
        <p className="text-sm text-muted-foreground">
          Manage your subscription and billing settings
        </p>
      </div>
      <NeedsUnrestrictedKey>The plan and its invoices cannot be shown here.</NeedsUnrestrictedKey>
    </div>
  ) : (
    <BillingDetails />
  );
}

function BillingDetails() {
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  // Tab opened synchronously inside the click (browsers block window.open after an await);
  // it is pointed at the Stripe URL once the portal session comes back.
  const portalTabRef = useRef<Window | null>(null);

  const {
    data: billing,
    isLoading: isPendingLoad,
    error,
    errorUpdateCount,
  } = useQuery({
    queryKey: ['billing', 'status'],
    queryFn: ({ signal }) => billingAPI.getStatus({ signal }),
  });
  const { loadError, refreshError, isLoading } = useQueryOutcome({
    data: billing,
    error,
    isLoading: isPendingLoad,
    errorUpdateCount,
  });

  const portalMutation = useMutation({
    mutationFn: () => {
      const returnUrl = window.location.href;
      return billingAPI.createPortalSession(returnUrl);
    },
    onSuccess: (data) => {
      const tab = portalTabRef.current;
      portalTabRef.current = null;
      if (tab && !tab.closed) {
        tab.location.href = data.url;
      } else {
        // Popup blocked (or closed): continue in this tab; Stripe returns here afterwards.
        window.location.assign(data.url);
      }
      setIsOpeningPortal(false);
    },
    onError: (portalError) => {
      portalTabRef.current?.close();
      portalTabRef.current = null;
      setIsOpeningPortal(false);
      toast.error('Failed to open billing portal', {
        description: portalError instanceof Error ? portalError.message : 'An error occurred',
      });
    },
  });

  const handleManageBilling = () => {
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    portalTabRef.current = tab;
    setIsOpeningPortal(true);
    portalMutation.mutate();
  };

  const handleViewPricing = () => {
    window.open(PRICING_URL, '_blank', 'noopener,noreferrer');
  };

  if (loadError) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <AlertCircle className="mb-4 h-12 w-12 text-destructive" />
        <h2 className="mb-2 text-lg font-semibold">Failed to load billing information</h2>
        <p className="text-muted-foreground">{loadError.message}</p>
      </div>
    );
  }

  const isPaidPlan = billing?.plan_tier && billing.plan_tier !== 'free';
  const hasStripeCustomer = billing?.has_stripe_customer ?? false;
  const hasSubscription = billing?.stripe_subscription_id;
  const planSummary = billing ? getPlanSummary(billing) : '';
  // The backend keeps stripe_current_period_end after a subscription is canceled, so the
  // date is a billing date only while a live subscription exists.
  const hasLiveSubscription = Boolean(
    hasSubscription &&
    billing?.stripe_subscription_status &&
    LIVE_SUBSCRIPTION_STATUSES.has(billing.stripe_subscription_status)
  );
  const endsAtPeriodEnd = Boolean(billing?.stripe_cancel_at_period_end);
  // Past due: the period has ended and the payment has not arrived.
  const periodIsOver =
    !!billing?.stripe_current_period_end &&
    new Date(billing.stripe_current_period_end).getTime() < Date.now();

  return (
    <div className="stack-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Billing</h1>
        <p className="text-sm text-muted-foreground">
          Manage your subscription and billing settings
        </p>
      </div>

      <RefreshFailed error={refreshError} />

      {/* Current Plan */}
      <Card>
        <CardHeader>
          <CardTitle>Current Plan</CardTitle>
          <CardDescription>Your current subscription plan and status</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="stack-y-4">
              <Skeleton className="h-8 w-32" />
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-4 w-64" />
            </div>
          ) : billing ? (
            <div className="stack-y-4">
              <div className="flex items-center gap-3">
                <PlanBadge planTier={billing.plan_tier} />
                {hasSubscription && (
                  <SubscriptionStatusBadge status={billing.stripe_subscription_status} />
                )}
              </div>

              <p className="text-sm text-muted-foreground">{planSummary}</p>

              {hasStripeCustomer && hasLiveSubscription && billing.stripe_current_period_end && (
                <div className="rounded-lg border p-4">
                  <div className="grid gap-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">
                        {endsAtPeriodEnd
                          ? 'Ends on'
                          : periodIsOver
                            ? 'Billing date'
                            : 'Next billing date'}
                      </span>
                      <span className="font-medium">
                        {new Date(billing.stripe_current_period_end).toLocaleDateString('en-US', {
                          year: 'numeric',
                          month: 'long',
                          day: 'numeric',
                        })}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">
                        {endsAtPeriodEnd ? 'Ends' : periodIsOver ? 'Was due' : 'Renews'}
                      </span>
                      <span className="font-medium">
                        {formatRelativeTime(billing.stripe_current_period_end)}
                      </span>
                    </div>
                    {endsAtPeriodEnd && (
                      <div className="mt-2 flex items-center gap-2 rounded-md border p-2 text-status-warning-foreground">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span className="text-sm">
                          Your subscription will cancel at the end of this billing period
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {!hasStripeCustomer && (
                <div className="rounded-lg border border-dashed p-4">
                  <p className="text-sm text-muted-foreground">
                    Subscribe through spooled.cloud to link a Stripe billing account. Plan limits
                    and pricing are listed on the public pricing page.
                  </p>
                </div>
              )}

              {!isPaidPlan && (
                <div className="rounded-lg border-2 border-dashed p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Sparkles className="mt-0.5 h-5 w-5 text-primary" />
                      <div>
                        <p className="font-medium">Need higher limits?</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          Compare plans and subscribe on spooled.cloud.
                        </p>
                      </div>
                    </div>
                    <Button onClick={handleViewPricing} size="sm" variant="outline">
                      <ExternalLink className="h-4 w-4" />
                      View pricing
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Manage Subscription */}
      <Card>
        <CardHeader>
          <CardTitle>Manage Subscription</CardTitle>
          <CardDescription>
            {hasStripeCustomer
              ? 'Open the Stripe billing portal in a new tab to manage payment methods and invoices'
              : 'Billing management becomes available after a Stripe account is linked'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-10 w-40" />
          ) : hasStripeCustomer ? (
            <div className="stack-y-4">
              <p className="text-sm text-muted-foreground">
                You will leave this dashboard and open Stripe&apos;s secure billing portal in a new
                tab where you can:
              </p>
              <ul className="stack-y-1 list-inside list-disc text-sm text-muted-foreground">
                <li>Update your payment method</li>
                <li>View and download invoices</li>
                <li>Change or cancel your subscription</li>
                <li>Update billing information</li>
              </ul>
              <Button
                onClick={handleManageBilling}
                disabled={portalMutation.isPending || isOpeningPortal}
              >
                {portalMutation.isPending || isOpeningPortal ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Opening Stripe portal...
                  </>
                ) : (
                  <>
                    <ExternalLink className="h-4 w-4" />
                    Open Stripe billing portal (new tab)
                  </>
                )}
              </Button>
            </div>
          ) : (
            <div className="stack-y-4">
              <p className="text-sm text-muted-foreground">
                This organization does not have a linked Stripe billing account yet. Subscribe on
                spooled.cloud to create one, then return here to manage invoices and payment
                methods.
              </p>
              <Button onClick={handleViewPricing} variant="outline">
                <ExternalLink className="h-4 w-4" />
                View pricing on spooled.cloud
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pricing CTA — no in-dashboard plan prices or feature matrices */}
      {!isPaidPlan && (
        <Card>
          <CardHeader>
            <CardTitle>Plans & pricing</CardTitle>
            <CardDescription>
              Current plan limits and prices are published on spooled.cloud
            </CardDescription>
          </CardHeader>
          <CardContent className="stack-y-4">
            <p className="text-sm text-muted-foreground">
              We do not show plan prices here because billing checkout happens on spooled.cloud.
              Visit the pricing page for up-to-date tiers, limits, and subscription options.
            </p>
            <Button onClick={handleViewPricing} size="lg">
              <ExternalLink className="h-4 w-4" />
              View pricing on spooled.cloud
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function BillingPage() {
  return (
    <ProtectedPage>
      <BillingContent />
    </ProtectedPage>
  );
}
