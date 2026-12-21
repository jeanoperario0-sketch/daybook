import type { AttachmentId } from '@daybook/core';
import { useEffect, useState } from 'react';
import { useMedia } from '../shared/use-journal-query';

export type AttachmentUrl =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly url: string }
  | { readonly status: 'missing' | 'damaged' | 'error'; readonly message: string };

/**
 * Decrypts an attachment into memory and exposes it as a `blob:` URL for an
 * `<img>` or `<audio>`. The URL lives only while the component shows it, is
 * typed with the stored type (never one taken from an imported file) and
 * names no file on the device.
 */
export function useAttachmentUrl(
  id: AttachmentId,
  variant: 'original' | 'thumbnail',
  enabled = true,
): AttachmentUrl {
  const media = useMedia();
  const key = `${id}/${variant}`;
  const [settled, setSettled] = useState<{ key: string; result: AttachmentUrl } | null>(null);
  const setResult = (result: AttachmentUrl) => setSettled({ key, result });

  useEffect(() => {
    if (!enabled) return;
    let url: string | null = null;
    let active = true;
    media.read(id, variant).then(
      (read) => {
        if (!active) return;
        if (!read.ok) {
          const status =
            read.error.kind === 'missing' || read.error.kind === 'damaged'
              ? read.error.kind
              : 'error';
          setResult({ status, message: read.error.message });
          return;
        }
        url = URL.createObjectURL(
          new Blob([new Uint8Array(read.value.bytes)], { type: read.value.type }),
        );
        setResult({ status: 'ready', url });
      },
      () => active && setResult({ status: 'error', message: 'This file could not be opened.' }),
    );
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
    // setResult only captures `key`, which follows id and variant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media, id, variant, enabled]);

  return enabled && settled?.key === key ? settled.result : { status: 'loading' };
}
