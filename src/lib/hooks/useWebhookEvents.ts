import { webhookEventsFor } from '@/lib/api/webhooks';
import { useDashboard } from './useDashboard';

/** The webhook events this server accepts, by its version from the overview. */
export function useWebhookEvents(selected: readonly string[] = [], enabled = true) {
  const { data } = useDashboard({ enabled });
  return webhookEventsFor(data?.system?.version, selected);
}
