import type { RestorePreview } from '@daybook/application';
import { cn } from '@daybook/ui';
import { plural } from '../shared/styles';
import { backupDate } from './dates';

type Area = keyof RestorePreview['backup'];

const AREAS: readonly { key: Area; label: string }[] = [
  { key: 'journalEntries', label: 'Journal entries' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'shoppingLists', label: 'Shopping lists' },
  { key: 'moods', label: 'Mood days' },
  { key: 'habits', label: 'Habits' },
  { key: 'goals', label: 'Goals' },
  { key: 'events', label: 'Calendar events' },
  { key: 'attachments', label: 'Photos and voice notes' },
];

const number = (value: number) => value.toLocaleString();

/**
 * What a checked backup holds, set out as a ledger: one row per part of the
 * diary, the backup's count beside this Daybook's, so the person can see
 * what a restore would bring back and what it would replace.
 */
export function RestoreLedger({
  preview,
  tone = 'paper',
}: {
  preview: RestorePreview;
  /** `cover` on the bookcloth setup screens, `paper` inside the app. */
  tone?: 'paper' | 'cover';
}) {
  const cover = tone === 'cover';
  const compare = preview.current !== null;
  const muted = cover ? 'text-sidebar-muted-foreground' : 'text-muted-foreground';
  const rule = cover ? 'border-white/15' : 'border-border';
  const notes: { text: string; warn?: boolean }[] = [];
  if (preview.changedSinceBackup > 0) {
    notes.push({
      warn: true,
      text: `${plural(preview.changedSinceBackup, 'record here was', 'records here were')} added or changed after this backup was made. Restoring removes ${preview.changedSinceBackup === 1 ? 'it' : 'them'}.`,
    });
  }
  if (preview.missingFiles > 0) {
    notes.push({
      text: `${plural(preview.missingFiles, 'photo or voice note was', 'photos or voice notes were')} already missing when the backup was made. ${preview.missingFiles === 1 ? 'It stays' : 'They stay'} listed, marked as missing.`,
    });
  }
  if (preview.upgradedFrom !== null) {
    notes.push({ text: 'Made by an earlier version of Daybook. It is updated as it is restored.' });
  }

  return (
    <div className={cn('w-full text-left', cover ? 'text-white' : 'text-foreground')}>
      <table className="w-full border-collapse text-sm">
        <caption className={cn('mb-2 text-left font-mono text-xs', muted)}>
          Backup made {backupDate.format(new Date(preview.info.createdAt))}
          {preview.info.appVersion ? ` · Daybook ${preview.info.appVersion}` : ''}
        </caption>
        <thead>
          <tr
            className={cn(
              'border-b font-mono text-[0.6875rem] tracking-widest uppercase',
              rule,
              muted,
            )}
          >
            <th scope="col" className="py-2 pr-3 text-left font-normal">
              <span className="sr-only">Part of your diary</span>
            </th>
            <th scope="col" className="py-2 pl-3 text-right font-normal">
              In backup
            </th>
            {compare && (
              <th scope="col" className="py-2 pl-3 text-right font-normal">
                Here now
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {AREAS.map(({ key, label }) => {
            const inBackup = preview.backup[key];
            const here = preview.current?.[key] ?? 0;
            const empty = inBackup === 0 && (!compare || here === 0);
            return (
              <tr key={key} className={cn('border-b last:border-b-0', rule, empty && muted)}>
                <th scope="row" className="py-2 pr-3 text-left font-normal">
                  {label}
                </th>
                <td className="py-2 pl-3 text-right font-mono tabular-nums">{number(inBackup)}</td>
                {compare && (
                  <td className={cn('py-2 pl-3 text-right font-mono tabular-nums', muted)}>
                    {number(here)}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {notes.length > 0 && (
        <ul className="mt-4 grid gap-2 text-sm">
          {notes.map((note) => (
            <li
              key={note.text}
              className={cn(
                'border-l-2 pl-3',
                note.warn
                  ? cover
                    ? 'border-sidebar-ribbon text-white'
                    : 'border-primary text-foreground'
                  : cn(rule, muted),
              )}
            >
              {note.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
