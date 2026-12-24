import { useEffect, useRef, type RefObject } from 'react';
import { mountTurnstile, type TurnstileHandle, type TurnstileState } from '@/lib/turnstile';

interface TurnstileWidgetProps {
  siteKey: string;
  /** Filled while the widget is on the page. */
  handleRef: RefObject<TurnstileHandle | null>;
  onChange: (state: TurnstileState | null) => void;
}

/** The Cloudflare challenge. A new mount is a new challenge. */
export function TurnstileWidget({ siteKey, handleRef, onChange }: TurnstileWidgetProps) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!box.current) return;
    onChange('loading');
    const handle = mountTurnstile(box.current, siteKey, onChange);
    handleRef.current = handle;
    return () => {
      handleRef.current = null;
      handle.remove();
      onChange(null);
    };
  }, [siteKey, handleRef, onChange]);

  return <div ref={box} data-testid="turnstile" className="min-h-[65px]" />;
}
