import * as React from 'react';
import { cn } from '@/lib/utils/cn';
import { Badge } from './badge';
import {
  Clock,
  Loader2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Pause,
  Calendar,
  Ban,
} from 'lucide-react';
import type { JobStatus } from '@/lib/types';

/** Job statuses, and states of other things (a workflow fails; a job ends in the dead-letter queue). */
type StatusVariant =
  JobStatus | 'failed' | 'paused' | 'active' | 'inactive' | 'healthy' | 'unhealthy';

interface StatusConfig {
  label: string;
  className: string;
  icon: React.ElementType;
  animate?: boolean;
}

const statusConfigs: Record<StatusVariant, StatusConfig> = {
  pending: {
    label: 'Pending',
    className: 'text-status-pending-foreground',
    icon: Clock,
  },
  scheduled: {
    label: 'Scheduled',
    className: 'text-status-scheduled-foreground',
    icon: Calendar,
  },
  processing: {
    label: 'Processing',
    className: 'border-status-processing bg-status-processing text-status-processing-foreground',
    icon: Loader2,
    animate: true,
  },
  completed: {
    label: 'Completed',
    className: 'text-status-completed-foreground',
    icon: CheckCircle2,
  },
  failed: {
    label: 'Failed',
    className: 'text-status-failed-text',
    icon: XCircle,
  },
  cancelled: {
    label: 'Cancelled',
    className: 'text-status-canceled-foreground',
    icon: Ban,
  },
  deadletter: {
    label: 'Dead Letter',
    className: 'text-status-failed-text',
    icon: AlertTriangle,
  },
  paused: {
    label: 'Paused',
    className: 'text-status-paused-foreground',
    icon: Pause,
  },
  active: {
    label: 'Active',
    className: 'text-status-completed-foreground',
    icon: CheckCircle2,
  },
  inactive: {
    label: 'Inactive',
    className: 'text-status-offline-foreground',
    icon: Pause,
  },
  healthy: {
    label: 'Healthy',
    className: 'text-status-completed-foreground',
    icon: CheckCircle2,
  },
  unhealthy: {
    label: 'Unhealthy',
    className: 'text-status-degraded-foreground',
    icon: AlertTriangle,
  },
};

interface StatusBadgeProps {
  status: StatusVariant;
  /** Show icon */
  showIcon?: boolean;
  /** Custom label override */
  label?: string;
  /** Size variant */
  size?: 'sm' | 'default';
  className?: string;
}

export function StatusBadge({
  status,
  showIcon = true,
  label,
  size = 'default',
  className,
}: StatusBadgeProps) {
  const config = statusConfigs[status] || statusConfigs.pending;
  const Icon = config.icon;

  return (
    <Badge
      variant="outline"
      className={cn(
        'font-medium',
        config.className,
        size === 'sm' && 'px-1.5 py-0 text-xs',
        className
      )}
    >
      {showIcon && (
        <Icon
          className={cn(
            'mr-1',
            size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5',
            config.animate && 'animate-spin'
          )}
        />
      )}
      {label || config.label}
    </Badge>
  );
}

interface JobStatusBadgeProps {
  status: JobStatus;
  showIcon?: boolean;
  size?: 'sm' | 'default';
  className?: string;
}

export function JobStatusBadge({ status, ...props }: JobStatusBadgeProps) {
  return <StatusBadge status={status} {...props} />;
}

interface QueueStatusBadgeProps {
  paused: boolean;
  showIcon?: boolean;
  size?: 'sm' | 'default';
  className?: string;
}

export function QueueStatusBadge({ paused, ...props }: QueueStatusBadgeProps) {
  return <StatusBadge status={paused ? 'paused' : 'active'} {...props} />;
}
