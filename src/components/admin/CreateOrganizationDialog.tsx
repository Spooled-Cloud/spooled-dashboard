import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Plus, Copy, Check, AlertTriangle, Building2 } from 'lucide-react';
import { OneTimeSecretFooter } from '@/components/ui/one-time-secret-footer';
import { adminAPI, type CreateOrgResponse } from '@/lib/api/admin';
import { useOneTimeSecret } from '@/lib/hooks/useOneTimeSecret';
import {
  SLUG_PATTERN,
  organizationNameError,
  organizationSlugError,
  slugFromName,
} from '@/lib/utils/organization-rules';

/** Leaves the plan out of the request: the server uses its own default for new organizations. */
const SERVER_DEFAULT_PLAN = 'default';

interface CreateOrganizationDialogProps {
  onSuccess?: () => void;
}

export function CreateOrganizationDialog({ onSuccess }: CreateOrganizationDialogProps) {
  const [open, setOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<CreateOrgResponse | null>(null);

  // Form fields
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [planTier, setPlanTier] = useState(SERVER_DEFAULT_PLAN);

  const resetForm = () => {
    setName('');
    setSlug('');
    setBillingEmail('');
    setPlanTier(SERVER_DEFAULT_PLAN);
    setError('');
    setResult(null);
  };

  const handleOpenChange = (newOpen: boolean) => {
    // The organization is made whatever happens to the dialog: stay open to show its key.
    if (!newOpen && isLoading) return;
    if (!newOpen) {
      if (result) onSuccess?.();
      resetForm();
    }
    setOpen(newOpen);
  };
  const secret = useOneTimeSecret(result?.api_key.key, () => handleOpenChange(false));

  const handleNameChange = (newName: string) => {
    // The slug follows the name until it is edited by hand.
    if (!slug || slug === slugFromName(name)) setSlug(slugFromName(newName));
    setName(newName);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const invalid = organizationNameError(name.trim()) ?? organizationSlugError(slug);
    setError(invalid ?? '');
    if (invalid) return;
    setIsLoading(true);

    try {
      const response = await adminAPI.createOrganization({
        name: name.trim(),
        slug,
        billing_email: billingEmail || undefined,
        plan_tier: planTier === SERVER_DEFAULT_PLAN ? undefined : planTier,
      });
      setResult(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create organization');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? handleOpenChange(true) : secret.requestClose())}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-2 h-4 w-4" />
          Create Organization
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg" onCopy={result ? secret.noteCopied : undefined}>
        {!result ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Building2 className="h-5 w-5" />
                Create Organization
              </DialogTitle>
              <DialogDescription>
                Create a new organization with an initial API key.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="stack-y-4">
              {error && (
                <div className="flex items-center gap-2 rounded-md p-3 text-sm text-destructive">
                  <AlertTriangle className="h-4 w-4" />
                  {error}
                </div>
              )}

              <div className="stack-y-2">
                <Label htmlFor="name">Organization Name</Label>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="Acme Corporation"
                  required
                  minLength={3}
                  maxLength={100}
                />
              </div>

              <div className="stack-y-2">
                <Label htmlFor="slug">Slug</Label>
                <Input
                  id="slug"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value.toLowerCase())}
                  placeholder="acme-corp"
                  required
                  minLength={3}
                  maxLength={50}
                  pattern={SLUG_PATTERN}
                  title="Starts with a letter; lowercase letters, digits and single hyphens"
                />
                <p className="text-xs text-muted-foreground">
                  3 to 50 lowercase letters, digits and hyphens, starting with a letter
                </p>
              </div>

              <div className="stack-y-2">
                <Label htmlFor="billing_email">Billing Email (optional)</Label>
                <Input
                  id="billing_email"
                  type="email"
                  value={billingEmail}
                  onChange={(e) => setBillingEmail(e.target.value)}
                  placeholder="billing@acme.com"
                />
              </div>

              <div className="stack-y-2">
                <Label htmlFor="plan_tier">Plan Tier</Label>
                <Select value={planTier} onValueChange={setPlanTier}>
                  <SelectTrigger id="plan_tier">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={SERVER_DEFAULT_PLAN}>Server default</SelectItem>
                    <SelectItem value="free">Free</SelectItem>
                    <SelectItem value="starter">Starter</SelectItem>
                    <SelectItem value="pro">Pro</SelectItem>
                    <SelectItem value="enterprise">Enterprise</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleOpenChange(false)}
                  disabled={isLoading}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isLoading}>
                  {isLoading ? 'Creating...' : 'Create Organization'}
                </Button>
              </DialogFooter>
            </form>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-green-600">
                <Check className="h-5 w-5" />
                Organization Created
              </DialogTitle>
              <DialogDescription>
                The organization has been created successfully. Make sure to save the API key below
                - it won't be shown again!
              </DialogDescription>
            </DialogHeader>

            <div className="stack-y-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Organization Details</CardTitle>
                </CardHeader>
                <CardContent className="stack-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Name:</span>
                    <span className="font-medium">{result.organization.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Slug:</span>
                    <span className="font-mono">{result.organization.slug}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Plan:</span>
                    <span className="font-medium">{result.organization.plan_tier}</span>
                  </div>
                </CardContent>
              </Card>

              <Card className="border-amber-500 bg-amber-50 dark:bg-amber-950/20">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="h-4 w-4" />
                    API Key (save this!)
                  </CardTitle>
                  <CardDescription className="text-amber-600 dark:text-amber-500">
                    This key will only be shown once. Copy it now!
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center gap-2">
                    <code
                      className="flex-1 rounded bg-background px-3 py-2 font-mono text-xs break-all"
                      data-testid="admin-created-api-key"
                    >
                      {typeof result.api_key?.key === 'string'
                        ? result.api_key.key
                        : 'Missing one-time key — create a key from the organization detail page.'}
                    </code>
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={secret.copy}
                      disabled={typeof result.api_key?.key !== 'string'}
                      aria-label="Copy API key"
                    >
                      {secret.copied ? (
                        <Check className="h-4 w-4 text-green-600" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>

            <OneTimeSecretFooter secret={secret} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
