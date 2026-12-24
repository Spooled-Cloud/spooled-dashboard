import { ProtectedPage } from '@/components/providers/ProtectedPage';
import { Building, ChevronRight, CreditCard, Key, User, Webhook } from 'lucide-react';

interface SettingsLinkProps {
  href: string;
  icon: React.ReactNode;
  title: string;
  description: string;
}

function SettingsLink({ href, icon, title, description }: SettingsLinkProps) {
  return (
    <a
      href={href}
      className="flex items-center gap-4 px-4 py-3 transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset"
    >
      <span className="shrink-0 text-muted-foreground">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </a>
  );
}

function SettingsContent() {
  return (
    <div className="stack-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Organization, access credentials, session details, and billing
        </p>
      </div>
      <div className="divide-y overflow-hidden rounded-lg border bg-card shadow-xs">
        <SettingsLink
          href="/settings/organization"
          icon={<Building className="h-4 w-4" />}
          title="Organization"
          description="Name, slug, members, and webhook signing token"
        />
        <SettingsLink
          href="/settings/api-keys"
          icon={<Key className="h-4 w-4" />}
          title="API Keys"
          description="Create, rotate, and revoke keys for programmatic access"
        />
        <SettingsLink
          href="/settings/webhooks"
          icon={<Webhook className="h-4 w-4" />}
          title="Webhooks"
          description="Endpoint URLs and delivery history for event notifications"
        />
        <SettingsLink
          href="/settings/profile"
          icon={<User className="h-4 w-4" />}
          title="Session"
          description="Organization context, API key ID, and token expiry"
        />
        <SettingsLink
          href="/settings/billing"
          icon={<CreditCard className="h-4 w-4" />}
          title="Billing"
          description="Current plan and Stripe customer portal"
        />
      </div>
    </div>
  );
}

export function SettingsPage() {
  return (
    <ProtectedPage>
      <SettingsContent />
    </ProtectedPage>
  );
}
