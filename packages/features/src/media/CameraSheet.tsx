import { Button, Sheet, SheetContent, SheetDescription, SheetTitle } from '@daybook/ui';
import { Camera, SwitchCamera } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const cameraMessage = (error: unknown): string => {
  const name = error instanceof DOMException || error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Daybook is not allowed to use the camera. Allow it in your browser settings, then try again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found.';
  if (name === 'NotReadableError') return 'The camera is in use by another app.';
  return 'The camera could not start.';
};

/** Browsers that can show a live camera inside the page. */
/**
 * A live camera inside Daybook (browsers). The frame is drawn straight onto
 * a canvas, so no copy of the photo is written anywhere before Daybook
 * encrypts it.
 */
export function CameraSheet({
  open,
  onOpenChange,
  onCapture,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCapture: (bytes: Uint8Array) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const attempt = `${String(open)}/${facing}`;
  const [outcome, setOutcome] = useState<{
    attempt: string;
    status: 'live' | 'error';
    error: string;
  } | null>(null);
  const status = outcome?.attempt === attempt ? outcome.status : 'starting';
  const error = outcome?.attempt === attempt ? outcome.error : '';
  const [taking, setTaking] = useState(false);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let active = true;
    const element = video.current;
    const settle = (status: 'live' | 'error', error = '') => setOutcome({ attempt, status, error });
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: facing, width: { ideal: 2560 }, height: { ideal: 1920 } },
      })
      .then(
        async (media) => {
          if (!active) {
            for (const track of media.getTracks()) track.stop();
            return;
          }
          stream = media;
          if (element) {
            element.srcObject = media;
            await element.play().catch(() => undefined);
          }
          settle('live');
        },
        (cause: unknown) => {
          if (!active) return;
          settle('error', cameraMessage(cause));
        },
      );
    return () => {
      active = false;
      for (const track of stream?.getTracks() ?? []) track.stop();
      if (element) element.srcObject = null;
    };
  }, [open, facing, attempt]);

  const shoot = async () => {
    const element = video.current;
    if (!element || !element.videoWidth) return;
    setTaking(true);
    const canvas = document.createElement('canvas');
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    canvas.getContext('2d')?.drawImage(element, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.92),
    );
    setTaking(false);
    if (!blob) return;
    onCapture(new Uint8Array(await blob.arrayBuffer()));
    onOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="mx-auto max-w-2xl gap-3 px-4 pt-5 sm:bottom-6 sm:rounded-2xl sm:border">
        <SheetTitle>Take a photo</SheetTitle>
        <SheetDescription className="sr-only">
          The camera view. Take the photo, or close to go back to the entry.
        </SheetDescription>
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-neutral-950">
          <video
            ref={video}
            playsInline
            muted
            aria-label="Camera view"
            className="size-full object-contain"
          />
          {status !== 'live' && (
            <p
              role={status === 'error' ? 'alert' : 'status'}
              className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-neutral-200"
            >
              {status === 'error' ? error : 'Starting the camera…'}
            </p>
          )}
        </div>
        <div className="flex items-center justify-between gap-3">
          <Button
            variant="ghost"
            onClick={() => setFacing((value) => (value === 'environment' ? 'user' : 'environment'))}
            disabled={status === 'error'}
          >
            <SwitchCamera aria-hidden /> Switch camera
          </Button>
          <Button size="lg" onClick={() => void shoot()} disabled={status !== 'live' || taking}>
            <Camera aria-hidden /> {taking ? 'Taking…' : 'Take photo'}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
