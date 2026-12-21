import {
  attachmentNameProblem,
  ATTACHMENT_NAME_MAX,
  formatDuration,
  type Attachment,
} from '@daybook/core';
import { Button, cn } from '@daybook/ui';
import { Mic, Pause, Pencil, Play, Square, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { field } from '../shared/styles';
import { useMedia } from '../shared/use-journal-query';
import { useAttachmentUrl } from './use-attachment-url';
import type { RecorderState } from './use-recorder';

export function VoiceNoteRow({
  note,
  readOnly,
  onRemove,
}: {
  note: Attachment;
  readOnly: boolean;
  onRemove: (note: Attachment) => void;
}) {
  const media = useMedia();
  const [armed, setArmed] = useState(false);
  const [wantsPlay, setWantsPlay] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(note.name);
  const [problem, setProblem] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const source = useAttachmentUrl(note.id, 'original', armed);
  const nameId = useId();
  const duration = note.durationMs ?? 0;
  const unavailable =
    source.status === 'missing' || source.status === 'damaged' || source.status === 'error';

  useEffect(() => {
    if (wantsPlay && source.status === 'ready' && audio.current) {
      setWantsPlay(false);
      // Older WebViews return nothing from play(); newer ones a promise that may reject.
      Promise.resolve(audio.current.play()).catch(() => setPlaying(false));
    }
  }, [wantsPlay, source]);

  const toggle = () => {
    const element = audio.current;
    if (playing && element) {
      element.pause();
      return;
    }
    if (!armed) setArmed(true);
    setWantsPlay(true);
  };

  const seek = (ms: number) => {
    setPosition(ms);
    if (audio.current && source.status === 'ready') audio.current.currentTime = ms / 1000;
  };

  const rename = async (event: FormEvent) => {
    event.preventDefault();
    const issue = attachmentNameProblem(name);
    if (issue) return setProblem(issue);
    const result = await media.rename(note.id, note.version, name);
    if (!result.ok) return setProblem(result.error.message);
    setProblem(null);
    setRenaming(false);
  };

  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b py-3 sm:grid-cols-[auto_minmax(0,14rem)_minmax(0,1fr)_auto]">
      <Button
        variant="outline"
        size="icon"
        className="rounded-full"
        onClick={toggle}
        disabled={unavailable}
        aria-label={`${playing ? 'Pause' : 'Play'} ${note.name}`}
      >
        {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
      </Button>

      <div className="min-w-0">
        {renaming ? (
          <form onSubmit={rename} className="flex flex-wrap items-center gap-2">
            <label htmlFor={nameId} className="sr-only">
              Name for this voice note
            </label>
            <input
              id={nameId}
              autoFocus
              value={name}
              maxLength={ATTACHMENT_NAME_MAX}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setRenaming(false);
                  setName(note.name);
                  setProblem(null);
                }
              }}
              className={cn(field, 'h-9 min-w-0 flex-1')}
            />
            <Button type="submit" size="sm">
              Save name
            </Button>
          </form>
        ) : (
          <p className="truncate font-bold">{note.name}</p>
        )}
        {problem && (
          <p role="alert" className="mt-1 text-sm text-destructive">
            {problem}
          </p>
        )}
        <p className="font-mono text-xs text-muted-foreground tabular-nums">
          {unavailable ? (
            <span className="text-destructive">{source.message}</span>
          ) : (
            <>
              {formatDuration(position)} / {formatDuration(duration)}
            </>
          )}
        </p>
      </div>

      <div className="col-span-3 row-start-2 sm:col-span-1 sm:row-start-auto">
        <input
          type="range"
          min={0}
          max={Math.max(duration, 1)}
          step={100}
          value={Math.min(position, duration)}
          onChange={(event) => seek(Number(event.target.value))}
          disabled={unavailable}
          aria-label={`Position in ${note.name}`}
          aria-valuetext={`${formatDuration(position)} of ${formatDuration(duration)}`}
          className="h-6 w-full cursor-pointer accent-primary disabled:cursor-default"
        />
      </div>

      {!readOnly && (
        <div className="flex items-center">
          {!renaming && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setName(note.name);
                setRenaming(true);
              }}
              aria-label={`Rename ${note.name}`}
            >
              <Pencil aria-hidden />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onRemove(note)}
            aria-label={`Delete ${note.name}`}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      )}

      {source.status === 'ready' && (
        <audio
          ref={audio}
          src={source.url}
          preload="auto"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setPosition(0);
          }}
          onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime * 1000)}
          className="hidden"
        />
      )}
    </li>
  );
}

/** The recorder while it runs: a ribbon dot, a running time, and its three choices. */
export function RecorderPanel({
  state,
  elapsed,
  canPause,
  saving,
  onPause,
  onResume,
  onStop,
  onDiscard,
}: {
  state: RecorderState;
  elapsed: number;
  canPause: boolean;
  saving: boolean;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onDiscard: () => void;
}) {
  const recording = state === 'recording';
  return (
    <div
      role="group"
      aria-label="Voice recorder"
      className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg border bg-card px-4 py-3"
    >
      <div className="flex items-center gap-3" role="status" aria-live="polite">
        <span
          aria-hidden
          className={cn(
            'size-3 rounded-full bg-primary',
            recording && 'animate-pulse motion-reduce:animate-none',
            state === 'paused' && 'bg-muted-foreground',
          )}
        />
        <span className="font-mono text-2xl tabular-nums">{formatDuration(elapsed)}</span>
        <span className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
          {state === 'starting'
            ? 'Starting…'
            : saving
              ? 'Saving…'
              : recording
                ? 'Recording'
                : 'Paused'}
        </span>
      </div>
      <div className="ml-auto flex flex-wrap gap-2">
        {canPause &&
          (state === 'paused' ? (
            <Button variant="outline" onClick={onResume} disabled={saving}>
              <Mic aria-hidden /> Resume
            </Button>
          ) : (
            <Button variant="outline" onClick={onPause} disabled={!recording || saving}>
              <Pause aria-hidden /> Pause
            </Button>
          ))}
        <Button variant="ghost" onClick={onDiscard} disabled={saving || state === 'starting'}>
          Discard
        </Button>
        <Button onClick={onStop} disabled={saving || state === 'starting'}>
          <Square aria-hidden /> Stop and save
        </Button>
      </div>
    </div>
  );
}
