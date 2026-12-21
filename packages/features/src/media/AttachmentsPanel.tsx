import { formatBytes, PHOTO_INPUT_MAX_BYTES, type Attachment } from '@daybook/core';
import { Button } from '@daybook/ui';
import { Camera, ImagePlus, Mic, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react';
import { useServices } from '../shared/services-context';
import { plural, sectionLabel } from '../shared/styles';
import { useToast } from '../shared/toaster';
import { useLiveQuery, useMedia } from '../shared/use-journal-query';
import { CameraSheet } from './CameraSheet';
import { canUseLiveCamera } from './capabilities';
import { PhotoPrint, PhotoViewer } from './PhotoPrints';
import { recordingSupport, useRecorder } from './use-recorder';
import { RecorderPanel, VoiceNoteRow } from './VoiceNotes';

/** What the picker offers. The file's content is checked again after it is chosen. */
const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif';

const baseName = (fileName: string) => fileName.replace(/\.[^.]+$/, '').slice(0, 120);

/**
 * Photos and voice notes of one journal entry: add from files or the camera,
 * record, view, play, rename and remove. Everything is stored encrypted on
 * this device; screens only ever hold decrypted copies in memory.
 */
export function AttachmentsPanel({
  ownerId,
  saved,
  readOnly,
}: {
  ownerId: string;
  /** False for a new entry not stored yet: its attachments go if it is never saved. */
  saved: boolean;
  readOnly: boolean;
}) {
  const media = useMedia();
  const { app, media: platform } = useServices();
  const toast = useToast();
  const list = useLiveQuery([media], () => media.list(ownerId), [ownerId]);
  const attachments = list.data ?? [];
  const photos = attachments.filter((item) => item.kind === 'photo');
  const notes = attachments.filter((item) => item.kind === 'audio');

  const pick = useRef<HTMLInputElement>(null);
  const capture = useRef<HTMLInputElement>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [camera, setCamera] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [savingNote, setSavingNote] = useState(false);
  const support = recordingSupport();

  const keepFiles = useCallback(() => {
    // Ask once that the browser keep Daybook's storage; Android keeps app storage anyway.
    if (platform.persistence.kind !== 'browser') return;
    void platform.persistence
      .persisted()
      .then((persisted) => (persisted === false ? platform.persistence.request() : undefined))
      .catch(() => undefined);
  }, [platform]);

  const addPhotos = async (items: readonly { bytes: Uint8Array; name?: string }[]) => {
    if (items.length === 0) return;
    setProblems([]);
    keepFiles();
    const failures: string[] = [];
    for (const [index, item] of items.entries()) {
      setProgress(
        items.length === 1 ? 'Adding photo…' : `Adding photo ${index + 1} of ${items.length}…`,
      );
      const result = await media.attachPhoto(ownerId, item.bytes, item.name);
      if (!result.ok)
        failures.push(item.name ? `${item.name}: ${result.error.message}` : result.error.message);
    }
    setProgress(null);
    setProblems(failures);
    const added = items.length - failures.length;
    if (added > 0) toast({ message: added === 1 ? 'Photo added' : `${added} photos added` });
  };

  const onFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    const tooBig = files.filter((file) => file.size > PHOTO_INPUT_MAX_BYTES);
    const items = await Promise.all(
      files
        .filter((file) => file.size <= PHOTO_INPUT_MAX_BYTES)
        .map(async (file) => ({
          bytes: new Uint8Array(await file.arrayBuffer()),
          name: baseName(file.name),
        })),
    );
    await addPhotos(items);
    if (tooBig.length > 0) {
      setProblems((current) => [
        ...current,
        ...tooBig.map(
          (file) =>
            `${baseName(file.name)}: Photos can be up to ${formatBytes(PHOTO_INPUT_MAX_BYTES)}. This one is ${formatBytes(file.size)}.`,
        ),
      ]);
    }
  };

  const choosePhotos = async () => {
    if (!platform.nativePhotos) return pick.current?.click();
    try {
      const chosen = await platform.nativePhotos.choose();
      await addPhotos(chosen.map((bytes) => ({ bytes })));
    } catch (error) {
      setProblems([error instanceof Error ? error.message : 'The photos could not be opened.']);
    }
  };

  const takePhoto = async () => {
    if (platform.nativePhotos) {
      try {
        const bytes = await platform.nativePhotos.take();
        if (bytes) await addPhotos([{ bytes }]);
      } catch (error) {
        setProblems([error instanceof Error ? error.message : 'The photo could not be taken.']);
      }
    } else if (canUseLiveCamera()) {
      setCamera(true);
    } else {
      capture.current?.click();
    }
  };

  const saveAtLimit = useRef<() => void>(() => undefined);
  const recorder = useRecorder({ onLimit: () => saveAtLimit.current() });
  const recorderRef = useRef(recorder);
  useLayoutEffect(() => {
    recorderRef.current = recorder;
  });

  const saveRecording = useCallback(async () => {
    setSavingNote(true);
    const recording = await recorderRef.current.stop();
    if (recording) {
      keepFiles();
      const result = await media.attachRecording(ownerId, recording.bytes, recording.durationMs);
      if (result.ok) toast({ message: 'Voice note saved' });
      else setProblems([result.error.message]);
    }
    setSavingNote(false);
  }, [media, ownerId, toast, keepFiles]);

  useLayoutEffect(() => {
    saveAtLimit.current = () => void saveRecording();
  });

  // A recording in progress is kept, not lost, when Daybook locks.
  useEffect(
    () =>
      app.lock.addBeforeLock(async () => {
        const state = recorderRef.current.state;
        if (state === 'recording' || state === 'paused') await saveRecording();
      }),
    [app.lock, saveRecording],
  );

  const remove = async (attachment: Attachment) => {
    const result = await media.remove(attachment.id);
    if (!result.ok) {
      toast({ message: result.error.message });
      return;
    }
    const what = attachment.kind === 'photo' ? 'Photo' : 'Voice note';
    toast({
      message: `${what} removed`,
      action: {
        label: 'Undo',
        run: () =>
          void media.restore(attachment.id).then((restored) =>
            toast({
              message: restored.ok ? `${what} restored` : 'It can no longer be restored.',
            }),
          ),
      },
    });
  };

  if (!media.available) {
    return (
      <section aria-label="Photos and voice notes" className="mt-8 border-t pt-5">
        <p className="text-sm text-muted-foreground">
          Photos and voice notes cannot be stored on this device.
        </p>
      </section>
    );
  }

  const busy = progress !== null || savingNote;
  const recorderActive = recorder.state !== 'idle';
  const counts = [
    photos.length > 0 ? plural(photos.length, 'photo', 'photos') : null,
    notes.length > 0 ? plural(notes.length, 'voice note', 'voice notes') : null,
  ].filter(Boolean);

  return (
    <section aria-labelledby={`attachments-${ownerId}`} className="mt-8 border-t pt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id={`attachments-${ownerId}`} className={sectionLabel}>
          Photos and voice notes
        </h2>
        {counts.length > 0 && (
          <p className="font-mono text-xs text-muted-foreground">{counts.join(' · ')}</p>
        )}
      </div>

      {!readOnly && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void choosePhotos()} disabled={busy}>
            <ImagePlus aria-hidden /> Add photos
          </Button>
          <Button variant="outline" onClick={() => void takePhoto()} disabled={busy}>
            <Camera aria-hidden /> Take photo
          </Button>
          {support.supported && (
            <Button
              variant="outline"
              onClick={() => void recorder.start()}
              disabled={busy || recorderActive}
            >
              <Mic aria-hidden /> Record voice note
            </Button>
          )}
          <input
            ref={pick}
            type="file"
            accept={PHOTO_ACCEPT}
            multiple
            hidden
            aria-hidden
            tabIndex={-1}
            data-testid="photo-input"
            onChange={(event) => void onFiles(event)}
          />
          <input
            ref={capture}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            aria-hidden
            tabIndex={-1}
            onChange={(event) => void onFiles(event)}
          />
        </div>
      )}

      {!support.supported && !readOnly && (
        <p className="mt-2 text-sm text-muted-foreground">
          This browser cannot record audio, so voice notes can only be played here.
        </p>
      )}

      {progress && (
        <p role="status" className="mt-3 font-mono text-xs text-muted-foreground">
          {progress}
        </p>
      )}
      {recorder.error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {recorder.error}
        </p>
      )}
      {problems.length > 0 && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-3 rounded-lg border border-destructive/40 p-3 text-sm"
        >
          <ul className="flex-1 space-y-1">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
          <Button
            variant="ghost"
            size="icon"
            className="-m-1 size-8"
            onClick={() => setProblems([])}
            aria-label="Dismiss"
          >
            <X aria-hidden />
          </Button>
        </div>
      )}

      {recorderActive && (
        <RecorderPanel
          state={recorder.state}
          elapsed={recorder.elapsed}
          canPause={support.canPause}
          saving={savingNote}
          onPause={recorder.pause}
          onResume={recorder.resume}
          onStop={() => void saveRecording()}
          onDiscard={recorder.discard}
        />
      )}

      {photos.length > 0 && (
        <ul aria-label="Photos" className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4">
          {photos.map((photo, index) => (
            <PhotoPrint
              key={photo.id}
              photo={photo}
              index={index}
              total={photos.length}
              onOpen={() => setViewing(index)}
            />
          ))}
        </ul>
      )}

      {notes.length > 0 && (
        <ul aria-label="Voice notes" className="mt-4 border-t">
          {notes.map((note) => (
            <VoiceNoteRow
              key={note.id}
              note={note}
              readOnly={readOnly}
              onRemove={(item) => void remove(item)}
            />
          ))}
        </ul>
      )}

      {attachments.length === 0 && list.status === 'ready' && !recorderActive && (
        <p className="mt-3 text-sm text-muted-foreground">
          {readOnly
            ? 'No photos or voice notes.'
            : 'Add photos from this day, or record what you want to remember in your own voice.'}
        </p>
      )}

      {!saved && attachments.length > 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          Save the entry to keep these. An entry that is never saved takes its photos and voice
          notes with it.
        </p>
      )}

      <PhotoViewer
        photos={photos}
        index={viewing}
        onIndexChange={setViewing}
        onClose={() => setViewing(null)}
        onRemove={(photo) => void remove(photo)}
        readOnly={readOnly}
      />
      <CameraSheet
        open={camera}
        onOpenChange={setCamera}
        onCapture={(bytes) => void addPhotos([{ bytes }])}
      />
    </section>
  );
}
