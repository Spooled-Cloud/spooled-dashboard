import { useState } from 'react';
import { copyText } from '@/lib/utils/clipboard';

export interface OneTimeSecret {
  /** Copied a moment ago (for the button). */
  copied: boolean;
  /** The clipboard refused: point at the text on screen. */
  copyFailed: boolean;
  /** Closing was tried while the secret was never copied. */
  askingToClose: boolean;
  copy: () => Promise<void>;
  /** The user copied the text by hand. */
  noteCopied: () => void;
  /** Close, or ask first when the secret was never copied. */
  requestClose: () => void;
  /** Close in any case. */
  close: () => void;
}

/** For a secret the API shows once: it must not go away by a stray Esc or click. */
export function useOneTimeSecret(secret: string | undefined, onClose: () => void): OneTimeSecret {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [asking, setAsking] = useState(false);

  const close = () => {
    setSaved(false);
    setCopied(false);
    setCopyFailed(false);
    setAsking(false);
    onClose();
  };

  return {
    copied,
    copyFailed,
    askingToClose: asking && !saved,
    copy: async () => {
      if (!secret) return;
      if (await copyText(secret)) {
        setSaved(true);
        setCopyFailed(false);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } else {
        setCopied(false);
        setCopyFailed(true);
      }
    },
    noteCopied: () => setSaved(true),
    requestClose: () => (secret && !saved ? setAsking(true) : close()),
    close,
  };
}
