import { EditorSession, type EditorSnapshot } from '@daybook/application';
import {
  isEntityId,
  parseLocalDate,
  type JournalEntryId,
  type JournalEntryStatus,
} from '@daybook/core';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
  cn,
} from '@daybook/ui';
import {
  ArrowLeft,
  Bold,
  Eye,
  Heading,
  Italic,
  List,
  ListOrdered,
  PenLine,
  Quote,
  Star,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react';
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router';
import { AttachmentsPanel } from '../media/AttachmentsPanel';
import { useServices } from '../shared/services-context';
import { ErrorState, LoadingLines } from '../shared/states';
import { useToast } from '../shared/toaster';
import { useJournal, useJournalQuery } from '../shared/use-journal-query';
import { formatLong, timeOfDay, today } from './dates';
import { CategoryPicker, TagInput } from './EntryMeta';
import { StructuredText } from './StructuredText';
import {
  continueBlock,
  toggleInlineStyle,
  toggleLineStyle,
  type InlineStyle,
  type LineStyle,
  type TextState,
} from './text-commands';

type Load =
  | { readonly status: 'loading' }
  | { readonly status: 'missing' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly session: EditorSession };

/** `/journal/:entryId`. With `?new=1`, an id with no stored entry opens as a new, empty entry. */
export default function JournalEditorPage() {
  const { entryId = '' } = useParams();
  return <EntryLoader key={entryId} entryId={entryId} />;
}

function EntryLoader({ entryId }: { entryId: string }) {
  const [params] = useSearchParams();
  const journal = useJournal();
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const valid = isEntityId(entryId);
  const session = load.status === 'ready' ? load.session : null;

  useEffect(() => {
    if (!valid) return;
    const id = entryId as JournalEntryId;
    let active = true;
    journal.get(id).then(
      (entry) => {
        if (!active) return;
        if (entry) {
          setLoad({ status: 'ready', session: new EditorSession({ service: journal, entry }) });
        } else if (params.get('new') === '1') {
          const entryDate = parseLocalDate(params.get('date') ?? '') ?? today();
          setLoad({
            status: 'ready',
            session: new EditorSession({
              service: journal,
              entry: null,
              id,
              initial: { entryDate },
            }),
          });
        } else {
          setLoad({ status: 'missing' });
        }
      },
      () => active && setLoad({ status: 'error' }),
    );
    return () => {
      active = false;
    };
    // The query string is read once, when the entry opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryId, journal, attempt, valid]);

  useEffect(() => () => session?.dispose(), [session]);

  if (session) return <Editor session={session} />;

  const status = valid ? load.status : 'missing';
  return (
    <div className="mx-auto w-full max-w-2xl">
      <BackLink />
      <h1 className="sr-only">Journal entry</h1>
      <div className="mt-8" aria-busy={status === 'loading'}>
        {status === 'loading' && <LoadingLines lines={4} />}
        {status === 'missing' && (
          <ErrorState message="This entry does not exist. It may have been deleted." />
        )}
        {status === 'error' && (
          <ErrorState
            message="This entry could not be opened."
            onRetry={() => {
              setLoad({ status: 'loading' });
              setAttempt((value) => value + 1);
            }}
          />
        )}
      </div>
    </div>
  );
}

function BackLink() {
  return (
    <Button asChild variant="ghost" className="-ml-3">
      <Link to="/journal">
        <ArrowLeft aria-hidden /> Journal
      </Link>
    </Button>
  );
}

const statusText = (snapshot: EditorSnapshot): string => {
  switch (snapshot.state) {
    case 'empty':
      return 'Not saved yet';
    case 'unsaved':
      return 'Unsaved changes';
    case 'saving':
      return 'Saving…';
    case 'saved':
      return snapshot.savedAt
        ? `Saved at ${timeOfDay.format(new Date(snapshot.savedAt))}`
        : 'Saved';
    case 'error':
      return 'Not saved';
    case 'conflict':
      return 'Changed elsewhere';
    case 'deleted':
      return 'Deleted';
  }
};

const FORMAT_TOOLS: readonly {
  label: string;
  icon: LucideIcon;
  line?: LineStyle;
  inline?: InlineStyle;
  keys?: string;
}[] = [
  { label: 'Heading', icon: Heading, line: 'heading' },
  { label: 'Bold', icon: Bold, inline: 'bold', keys: 'Ctrl+B' },
  { label: 'Italic', icon: Italic, inline: 'italic', keys: 'Ctrl+I' },
  { label: 'Bulleted list', icon: List, line: 'bullet' },
  { label: 'Numbered list', icon: ListOrdered, line: 'number' },
  { label: 'Quote', icon: Quote, line: 'quote' },
];

function Editor({ session }: { session: EditorSession }) {
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const { content, state } = snapshot;
  const { lock, media } = useServices().app;
  const navigate = useNavigate();
  const toast = useToast();
  const journal = useJournal();
  const tags = useJournalQuery((service) => service.listTags(), []);
  const categories = useJournalQuery((service) => service.listCategories(), []);
  const body = useRef<HTMLTextAreaElement>(null);
  const pendingSelection = useRef<[number, number] | null>(null);
  const leaving = useRef(false);
  const [preview, setPreview] = useState(false);
  const [changingDate, setChangingDate] = useState(false);
  const [saving, setSaving] = useState<JournalEntryStatus | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const dateId = useId();
  const titleId = useId();
  const bodyId = useId();

  // Save before the app locks, when the page is hidden (app switch, tab close) or unloaded.
  useEffect(() => lock.addBeforeLock(() => session.flush()), [lock, session]);
  useEffect(() => {
    const flush = () => void session.flush();
    const onVisibility = () => document.visibilityState === 'hidden' && flush();
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!session.hasUnsavedChanges) return;
      flush();
      event.preventDefault();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [session]);

  // Leaving with unsaved changes: save first; ask only if saving fails.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !leaving.current &&
      session.hasUnsavedChanges &&
      currentLocation.pathname !== nextLocation.pathname &&
      nextLocation.pathname !== `/journal/${session.getSnapshot().id}`,
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    let active = true;
    void session.flush().then((saved) => {
      if (!active) return;
      if (saved) blocker.proceed();
      else setConfirmLeave(true);
    });
    return () => {
      active = false;
    };
  }, [blocker, session]);

  useEffect(() => {
    const selection = pendingSelection.current;
    if (selection && body.current) {
      body.current.setSelectionRange(selection[0], selection[1]);
      pendingSelection.current = null;
    }
  });

  const applyText = (next: TextState) => {
    pendingSelection.current = [next.start, next.end];
    session.edit({ body: next.value });
    body.current?.focus();
  };

  const runTool = (tool: (typeof FORMAT_TOOLS)[number]) => {
    const element = body.current;
    if (!element) return;
    const current = {
      value: element.value,
      start: element.selectionStart,
      end: element.selectionEnd,
    };
    applyText(
      tool.line ? toggleLineStyle(current, tool.line) : toggleInlineStyle(current, tool.inline!),
    );
  };

  const onBodyKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const element = event.currentTarget;
    const current = {
      value: element.value,
      start: element.selectionStart,
      end: element.selectionEnd,
    };
    const mod = event.ctrlKey || event.metaKey;
    if (mod && (event.key === 'b' || event.key === 'i')) {
      event.preventDefault();
      applyText(toggleInlineStyle(current, event.key === 'b' ? 'bold' : 'italic'));
    } else if (event.key === 'Enter' && !event.shiftKey && !mod) {
      const next = continueBlock(current);
      if (next) {
        event.preventDefault();
        applyText(next);
      }
    }
  };

  const save = async (status: JournalEntryStatus) => {
    if (saving) return;
    setSaving(status);
    const stored = await session.save(status);
    setSaving(null);
    if (!stored) return;
    leaving.current = true;
    toast({ message: status === 'draft' ? 'Draft saved' : 'Entry saved' });
    void navigate('/journal');
  };

  const remove = async () => {
    const id = snapshot.id;
    leaving.current = true;
    session.dispose();
    if (!snapshot.entry) {
      // A new entry that was never saved takes its photos and voice notes with it.
      void media.removeAllFor(id);
      void navigate('/journal');
      return;
    }
    const result = await journal.remove(id);
    if (!result.ok) {
      leaving.current = false;
      toast({ message: result.error.message });
      return;
    }
    void navigate('/journal');
    toast({
      message: 'Entry deleted',
      action: {
        label: 'Undo',
        run: () =>
          void journal.restore(id).then((restored) =>
            toast({
              message: restored.ok ? 'Entry restored' : 'This entry can no longer be restored.',
            }),
          ),
      },
    });
  };

  const isEmpty = state === 'empty';
  const locked = state === 'deleted';

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col">
      <h1 className="sr-only">{snapshot.entry ? 'Edit journal entry' : 'New journal entry'}</h1>

      {/* Top bar */}
      <div className="sticky top-0 z-20 -mx-5 flex items-center gap-1 border-b bg-background/95 px-3 py-2 backdrop-blur md:static md:mx-0 md:border-none md:bg-transparent md:px-0 md:py-0 md:backdrop-blur-none">
        <BackLink />
        <p
          role="status"
          className={cn(
            'mr-auto ml-2 truncate font-mono text-xs text-muted-foreground',
            (state === 'error' || state === 'conflict') && 'text-destructive',
          )}
        >
          {statusText(snapshot)}
        </p>
        <Button
          variant="ghost"
          size="icon"
          aria-pressed={content.isFavorite}
          disabled={locked}
          onClick={() => session.edit({ isFavorite: !content.isFavorite })}
        >
          <Star className={cn(content.isFavorite && 'fill-primary text-primary')} aria-hidden />
          <span className="sr-only">Favorite</span>
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => (snapshot.entry ? setConfirmDelete(true) : void remove())}
        >
          <Trash2 aria-hidden />
          <span className="sr-only">{snapshot.entry ? 'Delete entry' : 'Discard entry'}</span>
        </Button>
      </div>

      {state === 'error' && (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 p-4 text-sm"
        >
          <span className="flex-1">
            {snapshot.error ?? 'Your changes are not saved yet.'} Your text is still here.
          </span>
          <Button size="sm" variant="outline" onClick={() => void session.flush()}>
            Try again
          </Button>
        </div>
      )}
      {state === 'conflict' && (
        <div role="alert" className="mt-4 rounded-lg border border-destructive/40 p-4 text-sm">
          <p>{snapshot.error} Choose which version to keep.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void session.keepMine()}>
              Keep my version
            </Button>
            <Button size="sm" variant="outline" onClick={() => void session.keepStored()}>
              Show the saved version
            </Button>
          </div>
        </div>
      )}
      {state === 'deleted' && (
        <div role="alert" className="mt-4 rounded-lg border border-destructive/40 p-4 text-sm">
          This entry was deleted, so changes here cannot be saved.{' '}
          <Link to="/journal" className="font-bold text-primary underline-offset-4 hover:underline">
            Back to the journal
          </Link>
        </div>
      )}

      {/* Page */}
      <div className="mt-6 flex flex-1 flex-col md:mt-10">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="font-mono text-xs tracking-widest text-primary uppercase">
            {formatLong(content.entryDate)}
          </p>
          {changingDate ? (
            <>
              <label htmlFor={dateId} className="sr-only">
                Entry date
              </label>
              <input
                id={dateId}
                type="date"
                autoFocus
                value={content.entryDate}
                onChange={(event) => {
                  const date = parseLocalDate(event.target.value);
                  if (date) session.edit({ entryDate: date });
                }}
                onBlur={() => setChangingDate(false)}
                className="h-8 rounded-md border bg-card px-2 font-mono text-xs"
              />
            </>
          ) : (
            <button
              type="button"
              onClick={() => setChangingDate(true)}
              disabled={locked}
              className="rounded font-mono text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Change date
            </button>
          )}
        </div>

        <label htmlFor={titleId} className="sr-only">
          Title
        </label>
        <input
          id={titleId}
          value={content.title}
          maxLength={200}
          readOnly={locked}
          placeholder="Title"
          autoComplete="off"
          onChange={(event) => session.edit({ title: event.target.value })}
          className="mt-3 w-full bg-transparent font-display text-3xl leading-tight text-foreground outline-none placeholder:text-muted-foreground/60 focus-visible:outline-none md:text-4xl"
        />

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <CategoryPicker
            value={content.categoryId}
            categories={categories.data ?? []}
            onChange={(categoryId) => session.edit({ categoryId })}
          />
          <TagInput
            value={content.tagNames}
            suggestions={tags.data ?? []}
            onChange={(tagNames) => session.edit({ tagNames })}
          />
        </div>

        <div className="mt-6 min-h-[45dvh] flex-1 border-t pt-6">
          {preview ? (
            content.body.trim() ? (
              <StructuredText body={content.body} />
            ) : (
              <p className="text-muted-foreground">Nothing to preview yet.</p>
            )
          ) : (
            <>
              <label htmlFor={bodyId} className="sr-only">
                Entry text
              </label>
              <textarea
                id={bodyId}
                ref={body}
                value={content.body}
                readOnly={locked}
                placeholder="Write about your day."
                onChange={(event) => session.edit({ body: event.target.value })}
                onKeyDown={onBodyKeyDown}
                className="[field-sizing:content] min-h-[45dvh] w-full resize-none bg-transparent text-[1.0625rem] leading-[1.75] text-foreground outline-none placeholder:text-muted-foreground/70 focus-visible:outline-none"
              />
            </>
          )}
        </div>

        <AttachmentsPanel ownerId={snapshot.id} saved={snapshot.entry !== null} readOnly={locked} />
      </div>

      {/* Tools and actions */}
      <div className="sticky bottom-0 z-20 -mx-5 mt-6 flex flex-wrap items-center gap-x-2 gap-y-2 border-t bg-background/95 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur md:mx-0 md:rounded-t-xl md:px-2">
        <div role="toolbar" aria-label="Formatting" className="flex items-center">
          {FORMAT_TOOLS.map((tool) => (
            <Button
              key={tool.label}
              variant="ghost"
              size="icon"
              disabled={preview || locked}
              title={tool.keys ? `${tool.label} (${tool.keys})` : tool.label}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => runTool(tool)}
            >
              <tool.icon aria-hidden />
              <span className="sr-only">{tool.label}</span>
            </Button>
          ))}
          <Button
            variant="ghost"
            size="icon"
            aria-pressed={preview}
            onClick={() => setPreview((value) => !value)}
            title={preview ? 'Back to writing' : 'Preview'}
          >
            {preview ? <PenLine aria-hidden /> : <Eye aria-hidden />}
            <span className="sr-only">Preview</span>
          </Button>
        </div>
        <div className="ml-auto flex w-full gap-2 sm:w-auto">
          <Button
            variant="outline"
            className="flex-1 sm:flex-none"
            disabled={isEmpty || locked || saving !== null}
            onClick={() => void save('draft')}
          >
            {saving === 'draft' ? 'Saving…' : 'Save draft'}
          </Button>
          <Button
            className="flex-1 sm:flex-none"
            disabled={isEmpty || locked || saving !== null}
            onClick={() => void save('saved')}
          >
            {saving === 'saved' ? 'Saving…' : 'Save entry'}
          </Button>
        </div>
      </div>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete this entry?</AlertDialogTitle>
          <AlertDialogDescription>
            It disappears from your journal, calendar and search. You can undo straight after; once
            Daybook locks, it is gone for good.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep entry</AlertDialogCancel>
            <AlertDialogAction destructive onClick={() => void remove()}>
              Delete entry
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmLeave}
        onOpenChange={(open) => {
          setConfirmLeave(open);
          if (!open && blocker.state === 'blocked') blocker.reset();
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>
            Your latest changes could not be saved{snapshot.error ? `: ${snapshot.error}` : '.'} If
            you leave now, they are lost.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay and keep editing</AlertDialogCancel>
            <AlertDialogAction
              destructive
              onClick={() => {
                leaving.current = true;
                if (blocker.state === 'blocked') blocker.proceed();
              }}
            >
              Leave without saving
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
