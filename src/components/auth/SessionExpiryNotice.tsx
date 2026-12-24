import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '@/stores/auth';

/** How long before the end of the session the notice appears. */
export const SESSION_NOTICE_MS = 10 * 60 * 1000;
const CHECK_INTERVAL_MS = 30 * 1000;
const TOAST_ID = 'session-expiry';

/**
 * The session ends at a fixed time and cannot be prolonged, and the page then goes to the login
 * page with whatever was typed on it. Say so in time: a sign-in in another tab is taken over
 * here, and the page stays as it is.
 *
 * The line stays at the top of the page. The toast is for somebody who is typing in a dialog
 * when the time comes; it goes away by itself, because it lies on the buttons of the page.
 */
export function SessionExpiryNotice() {
  const expiresAt = useAuthStore((s) => s.expiresAt);
  const [isNear, setIsNear] = useState(false);

  const title = expiresAt
    ? `Your session ends at ${new Date(expiresAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })}`
    : '';

  useEffect(() => {
    if (!expiresAt) {
      setIsNear(false);
      return;
    }
    const near = () => {
      const left = expiresAt - Date.now();
      return left > 0 && left <= SESSION_NOTICE_MS;
    };
    // A page that is opened in the last minutes shows the line at once and needs no toast.
    let told = near();
    setIsNear(told);
    const timer = setInterval(() => {
      const isNow = near();
      setIsNear(isNow);
      if (!isNow || told) return;
      told = true;
      toast.warning(title, {
        id: TOAST_ID,
        duration: 15_000,
        description: 'Sign in again in a new tab to keep what you typed.',
      });
    }, CHECK_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      toast.dismiss(TOAST_ID);
    };
  }, [expiresAt, title]);

  if (!isNear) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-20 mb-4 flex items-start gap-2 rounded-sm border border-amber-500/50 bg-card px-4 py-2 text-sm text-amber-700"
    >
      <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        {title}.{' '}
        <a href="/" target="_blank" rel="noopener" className="font-medium underline">
          Sign in again in a new tab
        </a>{' '}
        to stay on this page and keep what you typed.
      </span>
    </div>
  );
}
