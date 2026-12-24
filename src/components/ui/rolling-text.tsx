import { useEffect, useRef, useState } from 'react';

const ROLL_MS = 450;

/** Text whose changed characters roll in. At rest it is plain text, for readers and for search. */
export function RollingText({ children }: { children: string }) {
  const shown = useRef(children);
  const [from, setFrom] = useState<string | null>(null);

  useEffect(() => {
    if (shown.current === children) return;
    setFrom(shown.current);
    shown.current = children;
    const timer = setTimeout(() => setFrom(null), ROLL_MS);
    return () => clearTimeout(timer);
  }, [children]);

  if (from === null) return <>{children}</>;

  // Compared from the right: the ones stay in place when a number gets longer.
  const old = from.padStart(children.length).slice(-children.length);
  return (
    <span className="inline-flex whitespace-pre">
      <span className="sr-only">{children}</span>
      {[...children].map((char, i) => (
        <span key={`${i}${char}`} className={old[i] === char ? undefined : 'roll-in'} aria-hidden>
          {char}
        </span>
      ))}
    </span>
  );
}
