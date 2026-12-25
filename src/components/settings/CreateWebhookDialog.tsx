import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { webhooksAPI, DEFAULT_WEBHOOK_FORMAT } from '@/lib/api/webhooks';
import { useWebhookEvents } from '@/lib/hooks/useWebhookEvents';
import type { CreateWebhookRequest, WebhookEvent, WebhookFormat } from '@/lib/api/webhooks';
import { queryKeys } from '@/lib/query-client';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Plus, Loader2, AlertCircle, Webhook } from 'lucide-react';
import { toast } from 'sonner';
import { WebhookFormatField } from './WebhookFormatField';

interface CreateWebhookDialogProps {
  trigger?: React.ReactNode;
  onSuccess?: (webhookId: string) => void;
}

export function CreateWebhookDialog({ trigger, onSuccess }: CreateWebhookDialogProps) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  // Form state
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [selectedEvents, setSelectedEvents] = useState<WebhookEvent[]>([]);
  const [format, setFormat] = useState<WebhookFormat>(DEFAULT_WEBHOOK_FORMAT);
  const events = useWebhookEvents(selectedEvents, open);

  const createMutation = useMutation({
    mutationFn: (data: CreateWebhookRequest) => webhooksAPI.create(data),
    onSuccess: (webhook, request) => {
      toast.success('Webhook created', { description: webhook.name });
      // A backend older than 0.1.122 drops the field and answers without it: say so rather
      // than leave a webhook that sends JSON to a chat URL looking like a chat webhook.
      if (request.format && webhook.format !== request.format) {
        toast.warning('This server does not support webhook formats yet', {
          description: 'The webhook was created with the JSON format.',
        });
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.webhooks.all });
      handleOpenChange(false);
      onSuccess?.(webhook.id);
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Failed to create webhook');
    },
  });

  const resetForm = () => {
    setName('');
    setUrl('');
    setSecret('');
    setSelectedEvents([]);
    setFormat(DEFAULT_WEBHOOK_FORMAT);
    setError(null);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) resetForm();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Validate required fields
    if (!name.trim()) {
      setError('Webhook name is required');
      return;
    }
    if (!url.trim()) {
      setError('Webhook URL is required');
      return;
    }
    if (!url.trim().startsWith('https://')) {
      setError('Webhook URL must use HTTPS');
      return;
    }
    if (selectedEvents.length === 0) {
      setError('Select at least one event');
      return;
    }

    const request: CreateWebhookRequest = {
      name: name.trim(),
      url: url.trim(),
      events: selectedEvents,
      secret: secret.trim() || undefined,
      enabled: true,
      // JSON is the default: leaving it out keeps the request valid for older backends.
      format: format === DEFAULT_WEBHOOK_FORMAT ? undefined : format,
    };

    createMutation.mutate(request);
  };

  const toggleEvent = (event: WebhookEvent) => {
    setSelectedEvents((prev) =>
      prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event]
    );
  };

  const selectAllEvents = () => {
    setSelectedEvents(events.map((e) => e.value));
  };

  const clearEvents = () => {
    setSelectedEvents([]);
  };

  const selectJobEvents = () => {
    setSelectedEvents(events.filter((e) => e.value.startsWith('job.')).map((e) => e.value));
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger || (
          <Button size="sm">
            <Plus className="mr-2 h-4 w-4" />
            Create Webhook
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[600px]">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Create Outgoing Webhook</DialogTitle>
            <DialogDescription>
              Configure an HTTPS endpoint where Spooled will POST notifications when events occur
              (e.g., job.completed, queue.paused).
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            {error && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {/* Webhook Name */}
            <div className="grid gap-2">
              <Label htmlFor="name">Webhook Name *</Label>
              <Input
                id="name"
                placeholder="e.g., Production Notifications, Slack Alerts"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            {/* Webhook URL */}
            <div className="grid gap-2">
              <Label htmlFor="url">Endpoint URL *</Label>
              <Input
                id="url"
                type="url"
                placeholder="https://your-server.com/webhooks/spooled"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Must be an HTTPS URL that accepts POST requests
              </p>
            </div>

            {/* Format */}
            <WebhookFormatField id="format" value={format} onChange={setFormat} />

            {/* Secret */}
            <div className="grid gap-2">
              <Label htmlFor="secret">Secret (optional)</Label>
              <Input
                id="secret"
                type="password"
                placeholder="Used to sign webhook payloads"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                If provided, payloads will be signed with HMAC-SHA256
              </p>
            </div>

            {/* Events */}
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>Events *</Label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 text-xs"
                    onClick={selectJobEvents}
                  >
                    Job Events
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 text-xs"
                    onClick={selectAllEvents}
                  >
                    Select All
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 text-xs"
                    onClick={clearEvents}
                  >
                    Clear
                  </Button>
                </div>
              </div>
              <Card>
                <CardContent className="grid grid-cols-1 gap-2 p-3">
                  {events.map((event) => (
                    <label
                      key={event.value}
                      className="flex cursor-pointer items-start gap-3 rounded-md p-2"
                    >
                      <input
                        type="checkbox"
                        checked={selectedEvents.includes(event.value)}
                        onChange={() => toggleEvent(event.value)}
                        className="mt-1 h-4 w-4 rounded border-gray-300"
                      />
                      <div>
                        <p className="text-sm font-medium">{event.label}</p>
                        <p className="text-xs text-muted-foreground">{event.description}</p>
                      </div>
                    </label>
                  ))}
                </CardContent>
              </Card>
              <p className="text-xs text-muted-foreground">
                Selected: {selectedEvents.length} event{selectedEvents.length !== 1 ? 's' : ''}
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={createMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Creating...
                </>
              ) : (
                <>
                  <Webhook className="mr-2 h-4 w-4" />
                  Create Webhook
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
