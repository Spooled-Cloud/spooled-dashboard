import { Lock } from 'lucide-react';
import { Card, CardContent } from './card';

/** In place of what a queue-scoped key cannot do: the API answers it with 403. */
export function NeedsUnrestrictedKey({ children }: { children: React.ReactNode }) {
  return (
    <Card data-testid="needs-unrestricted-key">
      <CardContent className="flex items-start gap-3 p-6 text-sm text-muted-foreground">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          {children} This session&apos;s API key is limited to certain queues. Sign in with a key
          that covers every queue, or with an email code.
        </p>
      </CardContent>
    </Card>
  );
}
