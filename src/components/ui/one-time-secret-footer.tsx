import { Button } from './button';
import { DialogFooter } from './dialog';
import type { OneTimeSecret } from '@/lib/hooks/useOneTimeSecret';

/** Bottom of a dialog that shows a secret once: "Done", and the question before it is lost. */
export function OneTimeSecretFooter({ secret }: { secret: OneTimeSecret }) {
  return (
    <>
      {secret.copyFailed && (
        <p role="alert" className="text-xs text-destructive">
          Could not copy automatically. Select the key above and copy it manually.
        </p>
      )}
      {secret.askingToClose && (
        <p role="alert" className="text-sm text-destructive">
          You have not copied this key yet. Once this is closed it cannot be shown again.
        </p>
      )}
      <DialogFooter>
        {secret.askingToClose ? (
          <Button variant="destructive" onClick={secret.close}>
            Close without copying
          </Button>
        ) : (
          <Button onClick={secret.requestClose}>Done</Button>
        )}
      </DialogFooter>
    </>
  );
}
