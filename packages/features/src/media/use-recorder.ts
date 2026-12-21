import { AUDIO_BITS_PER_SECOND, AUDIO_MAX_MS } from '@daybook/core';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export type RecorderState = 'idle' | 'starting' | 'recording' | 'paused';

export interface Recording {
  readonly bytes: Uint8Array;
  readonly durationMs: number;
}

/** What this browser or WebView can do. Read once per render; cheap. */
export const recordingSupport = (): { supported: boolean; canPause: boolean } => {
  const supported =
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function';
  return {
    supported,
    canPause: supported && typeof MediaRecorder.prototype.pause === 'function',
  };
};

/** Formats Daybook keeps, in order of preference. Safari records MP4; Chromium and Firefox WebM or Ogg. */
const PREFERRED_TYPES = [
  'audio/webm;codecs=opus',
  'audio/ogg;codecs=opus',
  'audio/mp4',
  'audio/webm',
];

const pickType = (): string | undefined =>
  PREFERRED_TYPES.find((type) => {
    try {
      return MediaRecorder.isTypeSupported(type);
    } catch {
      return false;
    }
  });

export const microphoneMessage = (error: unknown): string => {
  const name = error instanceof DOMException || error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Daybook is not allowed to use the microphone. Allow it in your browser or device settings, then try again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No microphone was found on this device.';
  }
  if (name === 'NotReadableError') {
    return 'The microphone is in use by another app.';
  }
  return 'Recording could not start.';
};

/**
 * Records audio with MediaRecorder. Time excludes pauses. Recording stops
 * by itself at the longest allowed length. The microphone is released as
 * soon as recording stops, is discarded, or the screen goes away.
 */
export function useRecorder({ onLimit }: { onLimit?: () => void } = {}) {
  const [state, setState] = useState<RecorderState>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const clock = useRef({ startedAt: 0, banked: 0 });
  const stopping = useRef(false);
  const onLimitRef = useRef(onLimit);
  useLayoutEffect(() => {
    onLimitRef.current = onLimit;
  });

  const measure = () =>
    clock.current.banked +
    (clock.current.startedAt ? performance.now() - clock.current.startedAt : 0);

  const release = useCallback(() => {
    for (const track of stream.current?.getTracks() ?? []) track.stop();
    stream.current = null;
    recorder.current = null;
    chunks.current = [];
    clock.current = { startedAt: 0, banked: 0 };
  }, []);

  useEffect(() => {
    if (state !== 'recording') return;
    const timer = setInterval(() => {
      const now = measure();
      setElapsed(now);
      if (now >= AUDIO_MAX_MS) onLimitRef.current?.();
    }, 250);
    return () => clearInterval(timer);
  }, [state]);

  // Never leave the microphone on after the screen closes.
  useEffect(
    () => () => {
      const active = recorder.current;
      if (active && active.state !== 'inactive') {
        active.ondataavailable = null;
        active.onstop = null;
        try {
          active.stop();
        } catch {
          // Already stopped.
        }
      }
      for (const track of stream.current?.getTracks() ?? []) track.stop();
    },
    [],
  );

  const start = useCallback(async () => {
    if (recorder.current) return;
    setError(null);
    setElapsed(0);
    setState('starting');
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = media;
      const mimeType = pickType();
      const next = new MediaRecorder(media, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
      });
      chunks.current = [];
      next.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      recorder.current = next;
      next.start(1000);
      clock.current = { startedAt: performance.now(), banked: 0 };
      setState('recording');
    } catch (cause) {
      release();
      setError(microphoneMessage(cause));
      setState('idle');
    }
  }, [release]);

  const pause = useCallback(() => {
    const active = recorder.current;
    if (!active || active.state !== 'recording') return;
    active.pause();
    clock.current = { startedAt: 0, banked: measure() };
    setElapsed(clock.current.banked);
    setState('paused');
  }, []);

  const resume = useCallback(() => {
    const active = recorder.current;
    if (!active || active.state !== 'paused') return;
    active.resume();
    clock.current = { ...clock.current, startedAt: performance.now() };
    setState('recording');
  }, []);

  /** Stops and hands back the recording, or null if nothing was recorded. */
  const stop = useCallback(async (): Promise<Recording | null> => {
    const active = recorder.current;
    if (!active || stopping.current) return null;
    stopping.current = true;
    const durationMs = Math.min(measure(), AUDIO_MAX_MS);
    const done = new Promise<void>((resolve) => {
      active.onstop = () => resolve();
    });
    if (active.state !== 'inactive') active.stop();
    await done;
    const blob = new Blob(chunks.current, { type: active.mimeType });
    stopping.current = false;
    release();
    setState('idle');
    setElapsed(0);
    if (blob.size === 0) return null;
    return { bytes: new Uint8Array(await blob.arrayBuffer()), durationMs };
  }, [release]);

  const discard = useCallback(() => {
    const active = recorder.current;
    if (active && active.state !== 'inactive') {
      active.ondataavailable = null;
      active.stop();
    }
    release();
    setState('idle');
    setElapsed(0);
  }, [release]);

  return {
    state,
    elapsed,
    error,
    start,
    pause,
    resume,
    stop,
    discard,
    clearError: () => setError(null),
  };
}
