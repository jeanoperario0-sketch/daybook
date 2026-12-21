import { formatBytes, type Attachment } from '@daybook/core';
import { Button, cn, Sheet, SheetContent, SheetDescription, SheetTitle } from '@daybook/ui';
import { ChevronLeft, ChevronRight, ImageOff, Trash2 } from 'lucide-react';
import { useEffect, type KeyboardEvent } from 'react';
import { useAttachmentUrl } from './use-attachment-url';

/**
 * Photo corner mounts: two ink triangles holding opposite corners of a
 * print, the way photos are tipped into a paper diary.
 */
function Mounts() {
  return (
    <>
      <span
        aria-hidden
        className="pointer-events-none absolute top-0.5 left-0.5 z-10 size-3.5 bg-foreground/85 [clip-path:polygon(0_0,100%_0,0_100%)]"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute right-0.5 bottom-0.5 z-10 size-3.5 bg-foreground/85 [clip-path:polygon(100%_0,100%_100%,0_100%)]"
      />
    </>
  );
}

export function PhotoPrint({
  photo,
  index,
  total,
  onOpen,
}: {
  photo: Attachment;
  index: number;
  total: number;
  onOpen: () => void;
}) {
  const image = useAttachmentUrl(photo.id, photo.hasThumbnail ? 'thumbnail' : 'original');
  const unavailable =
    image.status === 'missing' || image.status === 'damaged' || image.status === 'error';
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${photo.name}, photo ${index + 1} of ${total}${unavailable ? ', file missing' : ''}`}
        className={cn(
          'group relative block aspect-[4/3] w-full rounded-[3px] bg-card p-1.5 shadow-sm ring-1 ring-border transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0',
          unavailable && 'bg-transparent shadow-none ring-0',
        )}
      >
        {!unavailable && <Mounts />}
        {image.status === 'ready' ? (
          <img src={image.url} alt="" className="size-full object-cover" draggable={false} />
        ) : unavailable ? (
          <span className="flex size-full flex-col items-center justify-center gap-1 rounded-[2px] border border-dashed text-muted-foreground">
            <ImageOff className="size-5" aria-hidden />
            <span className="font-mono text-[0.625rem] tracking-widest uppercase">
              File missing
            </span>
          </span>
        ) : (
          <span className="block size-full animate-pulse bg-muted motion-reduce:animate-none" />
        )}
      </button>
    </li>
  );
}

/** Full-screen photo, on a dark ground that lets the picture's own colours show. */
export function PhotoViewer({
  photos,
  index,
  onIndexChange,
  onClose,
  onRemove,
  readOnly,
}: {
  photos: readonly Attachment[];
  index: number | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onRemove: (photo: Attachment) => void;
  readOnly: boolean;
}) {
  const photo = index === null ? undefined : photos[index];
  const open = photo !== undefined;

  useEffect(() => {
    if (index !== null && index >= photos.length) {
      if (photos.length === 0) onClose();
      else onIndexChange(photos.length - 1);
    }
  }, [index, photos.length, onClose, onIndexChange]);

  const step = (delta: number) => {
    if (index === null || photos.length < 2) return;
    onIndexChange((index + delta + photos.length) % photos.length);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft') step(-1);
    else if (event.key === 'ArrowRight') step(1);
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        onKeyDown={onKeyDown}
        className="top-0 h-[100dvh] max-h-none gap-0 rounded-none border-0 bg-neutral-950 p-0 text-neutral-100"
      >
        {photo && (
          <>
            <SheetTitle className="sr-only">{photo.name}</SheetTitle>
            <SheetDescription className="sr-only">
              Photo {index! + 1} of {photos.length}. Use the arrow keys to move between photos.
            </SheetDescription>
            <FullPhoto photo={photo} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/10 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{photo.name}</p>
                <p className="font-mono text-xs text-neutral-400">
                  {photo.width} × {photo.height} · {formatBytes(photo.byteSize)} · {index! + 1} of{' '}
                  {photos.length}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-neutral-100 hover:bg-white/10 hover:text-white"
                  onClick={() => step(-1)}
                  disabled={photos.length < 2}
                  aria-label="Previous photo"
                >
                  <ChevronLeft aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-neutral-100 hover:bg-white/10 hover:text-white"
                  onClick={() => step(1)}
                  disabled={photos.length < 2}
                  aria-label="Next photo"
                >
                  <ChevronRight aria-hidden />
                </Button>
                {!readOnly && (
                  <Button
                    variant="ghost"
                    className="text-neutral-100 hover:bg-white/10 hover:text-white"
                    onClick={() => onRemove(photo)}
                  >
                    <Trash2 aria-hidden /> Remove photo
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function FullPhoto({ photo }: { photo: Attachment }) {
  const image = useAttachmentUrl(photo.id, 'original');
  return (
    <div className="relative min-h-0 flex-1 p-3 pt-14">
      {image.status === 'ready' ? (
        <img src={image.url} alt={photo.name} className="size-full object-contain" />
      ) : image.status === 'loading' ? (
        <p
          role="status"
          className="grid size-full place-items-center font-mono text-xs text-neutral-400"
        >
          Opening photo…
        </p>
      ) : (
        <div role="alert" className="mx-auto grid size-full max-w-sm content-center text-center">
          <ImageOff className="mx-auto size-8 text-neutral-400" aria-hidden />
          <p className="mt-3">{image.message}</p>
          <p className="mt-1 text-sm text-neutral-400">
            Remove it here, or restore a backup that has it.
          </p>
        </div>
      )}
    </div>
  );
}
