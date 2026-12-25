import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle, Loader2, Key, Copy, Check, AlertTriangle } from 'lucide-react';
import { organizationsAPI } from '@/lib/api/organizations';
import type { CreateOrganizationResponse } from '@/lib/api/organizations';
import { copyText } from '@/lib/utils/clipboard';
import { isHostedService } from '@/lib/config/runtime';
import { AuthFrame } from './AuthFrame';
import {
  SLUG_PATTERN,
  organizationNameError,
  organizationSlugError,
  slugFromName,
} from '@/lib/utils/organization-rules';

export function OnboardingPage() {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [adminKey, setAdminKey] = useState('');
  const [showAdminKey, setShowAdminKey] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<CreateOrganizationResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  // The slug follows the name until it is edited by hand.
  const handleNameChange = (value: string) => {
    if (!slug || slug === slugFromName(name)) setSlug(slugFromName(value));
    setName(value);
  };

  const handleCopyKey = async () => {
    if (!result?.api_key.key) return;
    const done = await copyText(result.api_key.key);
    // Clipboard blocked (permissions, insecure context): the key is selectable above
    setCopyFailed(!done);
    setCopied(done);
    if (done) setTimeout(() => setCopied(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const invalid = organizationNameError(name.trim()) ?? organizationSlugError(slug);
    setError(invalid ?? '');
    if (invalid) return;
    setIsLoading(true);

    try {
      const response = await organizationsAPI.create(
        {
          name: name.trim(),
          slug,
          billing_email: billingEmail || undefined,
        },
        {
          adminKey: adminKey.trim() || undefined,
        }
      );

      setResult(response);
    } catch (err) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Failed to create organization. Please try again.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Success screen with API key
  if (result) {
    return (
      <AuthFrame
        wide
        title="Organization created"
        subtitle={
          <>
            <strong>{result.organization.name}</strong> is ready. Save its API key now.
          </>
        }
        tagline="Keep this key somewhere safe."
      >
        <div className="stack-y-6">
          {/* Warning about saving the key */}
          <Alert className="border-amber-500 bg-amber-50 dark:bg-amber-950">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <AlertDescription className="text-amber-800 dark:text-amber-200">
              <strong>Important:</strong> Save your API key now! This is the only time it will be
              shown. You'll need it to log in.
            </AlertDescription>
          </Alert>

          {/* API Key Display */}
          <div className="stack-y-2">
            <Label className="flex items-center gap-2">
              <Key className="h-4 w-4" />
              Your API Key
            </Label>
            <div className="flex gap-2">
              <Input value={result.api_key.key} readOnly className="font-mono text-sm" />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleCopyKey}
                aria-label="Copy API key"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-green-600" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </Button>
            </div>
            {copyFailed && (
              <p role="alert" className="text-xs text-destructive">
                Could not copy automatically. Select the key above and copy it manually.
              </p>
            )}
            <p className="text-xs text-muted-foreground">Key name: {result.api_key.name}</p>
          </div>

          {/* Organization Info */}
          <div className="stack-y-1 rounded-md bg-muted p-4">
            <p className="text-sm">
              <span className="text-muted-foreground">Organization:</span>{' '}
              <strong>{result.organization.name}</strong>
            </p>
            <p className="text-sm">
              <span className="text-muted-foreground">Slug:</span>{' '}
              <code className="rounded bg-background px-1">{result.organization.slug}</code>
            </p>
            <p className="text-sm">
              <span className="text-muted-foreground">Plan:</span> {result.organization.plan_tier}
            </p>
          </div>

          {/* Next Steps */}
          <div className="stack-y-3">
            <h4 className="font-medium">Next Steps:</h4>
            <ol className="stack-y-2 list-inside list-decimal text-sm text-muted-foreground">
              <li>
                <strong>Copy and save</strong> your API key somewhere secure
              </li>
              <li>
                <strong>Go to login</strong> and paste your API key to sign in
              </li>
              {result.organization.billing_email && (
                <li>
                  <strong>Confirm your billing email</strong> in Settings → Organization to sign in
                  with an email code later
                </li>
              )}
              <li>
                <strong>Create additional API keys</strong> in Settings → API Keys
              </li>
            </ol>
          </div>

          <Button asChild className="w-full">
            <a href="/">Go to Login</a>
          </Button>
        </div>
      </AuthFrame>
    );
  }

  // Form screen
  return (
    <AuthFrame title="Create Organization" subtitle="You get an API key for it right away.">
      <form onSubmit={handleSubmit} className="stack-y-4">
        {error && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="stack-y-2">
          <Label htmlFor="name">Organization Name</Label>
          <Input
            id="name"
            type="text"
            placeholder="My Company"
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            required
            minLength={3}
            maxLength={100}
            disabled={isLoading}
          />
        </div>

        <div className="stack-y-2">
          <Label htmlFor="slug">URL Slug</Label>
          <Input
            id="slug"
            type="text"
            placeholder="my-company"
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
            required
            disabled={isLoading}
            minLength={3}
            maxLength={50}
            pattern={SLUG_PATTERN}
            title="Starts with a letter; lowercase letters, digits and single hyphens"
          />
          <p className="text-xs text-muted-foreground">
            Used in URLs and API endpoints. 3 to 50 lowercase letters, digits and hyphens, starting
            with a letter.
          </p>
        </div>

        <div className="stack-y-2">
          <Label htmlFor="billingEmail">Billing Email (optional)</Label>
          <Input
            id="billingEmail"
            type="email"
            placeholder="billing@example.com"
            value={billingEmail}
            onChange={(e) => setBillingEmail(e.target.value)}
            disabled={isLoading}
          />
        </div>

        {/* Admin Key Section */}
        <div className="border-t pt-4">
          <button
            type="button"
            onClick={() => setShowAdminKey(!showAdminKey)}
            className="flex w-full items-center justify-between text-sm text-muted-foreground hover:text-foreground"
          >
            <span className="flex items-center gap-2">
              <Key className="h-4 w-4" />
              Admin Access
            </span>
            <span>{showAdminKey ? '−' : '+'}</span>
          </button>

          {showAdminKey && (
            <div className="stack-y-2 mt-3">
              <Label htmlFor="adminKey">Admin API Key</Label>
              <Input
                id="adminKey"
                type="password"
                placeholder="Enter admin key..."
                value={adminKey}
                onChange={(e) => setAdminKey(e.target.value)}
                disabled={isLoading}
              />
              <p className="text-xs text-muted-foreground">
                Required when public registration is disabled (REGISTRATION_MODE=closed)
              </p>
            </div>
          )}
        </div>

        <Button type="submit" className="w-full" disabled={isLoading || !name || !slug}>
          {isLoading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Creating...
            </>
          ) : (
            'Create Organization'
          )}
        </Button>

        {isHostedService() && (
          <p className="text-center text-xs text-muted-foreground">
            By creating an organization you agree to the{' '}
            <a
              href="https://spooled.cloud/terms/"
              target="_blank"
              rel="noopener"
              className="underline hover:text-foreground"
            >
              Terms of Service
            </a>{' '}
            and the{' '}
            <a
              href="https://spooled.cloud/privacy/"
              target="_blank"
              rel="noopener"
              className="underline hover:text-foreground"
            >
              Privacy Policy
            </a>
            .
          </p>
        )}

        <div className="text-center">
          <a href="/" className="text-sm text-muted-foreground hover:text-foreground">
            Already have an API key? Sign in
          </a>
        </div>
      </form>
    </AuthFrame>
  );
}
