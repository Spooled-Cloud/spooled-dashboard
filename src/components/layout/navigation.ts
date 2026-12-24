import {
  AlertTriangle,
  Briefcase,
  Building,
  Clock,
  CreditCard,
  GitBranch,
  Key,
  LayoutDashboard,
  Layers,
  Server,
  User,
  Webhook,
} from 'lucide-react';

export interface NavItemConfig {
  label: string;
  href: string;
  Icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  featureFlag?: 'workflows' | 'schedules';
}

export const mainNavigation: NavItemConfig[] = [
  { label: 'Dashboard', href: '/dashboard', Icon: LayoutDashboard },
  { label: 'Jobs', href: '/jobs', Icon: Briefcase },
  { label: 'Dead Letter Queue', href: '/jobs/dlq', Icon: AlertTriangle },
  { label: 'Queues', href: '/queues', Icon: Layers },
  { label: 'Workers', href: '/workers', Icon: Server },
  { label: 'Workflows', href: '/workflows', Icon: GitBranch, featureFlag: 'workflows' },
  { label: 'Schedules', href: '/schedules', Icon: Clock, featureFlag: 'schedules' },
];

export const settingsNavigation: NavItemConfig[] = [
  { label: 'API Keys', href: '/settings/api-keys', Icon: Key },
  { label: 'Webhooks', href: '/settings/webhooks', Icon: Webhook },
  { label: 'Organization', href: '/settings/organization', Icon: Building },
  { label: 'Billing', href: '/settings/billing', Icon: CreditCard },
  { label: 'Session', href: '/settings/profile', Icon: User },
];

export function enabledNavigation(features: {
  enableWorkflows: boolean;
  enableSchedules: boolean;
}): NavItemConfig[] {
  return mainNavigation.filter((item) => {
    if (item.featureFlag === 'workflows') return features.enableWorkflows;
    if (item.featureFlag === 'schedules') return features.enableSchedules;
    return true;
  });
}
