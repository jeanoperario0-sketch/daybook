import type { EntityId } from './id';
import type { LocalDate } from './local-date';

export type JournalEntryId = EntityId<'journal-entry'>;
export type JournalTagId = EntityId<'journal-tag'>;
export type JournalCategoryId = EntityId<'journal-category'>;

/**
 * A draft is still being written: it is kept, searchable and on the calendar,
 * but not counted in totals until it is saved as an entry.
 */
export type JournalEntryStatus = 'draft' | 'saved';

export interface JournalTag {
  readonly id: JournalTagId;
  readonly name: string;
}

export interface JournalCategory {
  readonly id: JournalCategoryId;
  readonly name: string;
}

/** The parts of an entry the person edits. */
export interface JournalEntryContent {
  readonly entryDate: LocalDate;
  readonly title: string;
  /** Structured text: paragraphs, `#` headings, `-` and `1.` lists, `>` quotes, `**bold**`, `*italic*`. */
  readonly body: string;
  readonly status: JournalEntryStatus;
  readonly isFavorite: boolean;
  readonly categoryId: JournalCategoryId | null;
  /** Tag names; tags are created on first use. */
  readonly tagNames: readonly string[];
}

export interface JournalEntry extends Omit<JournalEntryContent, 'tagNames'> {
  readonly id: JournalEntryId;
  readonly tags: readonly JournalTag[];
  /** Incremented on every change; an update must name the version it was based on. */
  readonly version: number;
  /** ISO 8601 UTC. Set once, on creation. */
  readonly createdAt: string;
  /** ISO 8601 UTC. Changes on every update. */
  readonly updatedAt: string;
}

export const JOURNAL_TITLE_MAX = 200;
export const JOURNAL_BODY_MAX = 200_000;
export const JOURNAL_TAG_MAX = 40;
export const JOURNAL_TAGS_PER_ENTRY = 20;
export const JOURNAL_CATEGORY_MAX = 40;

/** Trims, collapses inner whitespace and drops a leading `#`. Empty means "no tag". */
export const normalizeTagName = (name: string): string =>
  name.trim().replace(/^#+/, '').replace(/\s+/g, ' ').trim().slice(0, JOURNAL_TAG_MAX);

/** Unique (case-insensitive), non-empty, normalized tag names, in first-seen order. */
export const normalizeTagNames = (names: readonly string[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names) {
    const name = normalizeTagName(raw);
    const key = name.toLocaleLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result.slice(0, JOURNAL_TAGS_PER_ENTRY);
};

/** True when there is nothing worth keeping: no title and no text. */
export const isBlankContent = (content: Pick<JournalEntryContent, 'title' | 'body'>): boolean =>
  content.title.trim() === '' && content.body.trim() === '';

/** Body text with structured-text markup removed, for previews and word counts. */
export const plainText = (body: string): string =>
  body
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s{0,3}(#{1,3}\s+|>\s?|[-*]\s+|\d+[.)]\s+)/, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1$2'),
    )
    .join('\n')
    .trim();

const LINE_MARKUP = /(^|\n)[ \t]{0,3}(?:#{1,3}\s+|>\s?|[-*]\s+|\d+[.)]\s+)/g;
const EMPHASIS = /\*+(?=\S)|(?<=\S)\*+/g;

/**
 * Structured text as one line for previews and search snippets: markup is
 * dropped and lines are joined with a middle dot, or a space after a sentence.
 * Works on any fragment of a body, including one cut mid-line.
 */
export const flattenText = (text: string): string =>
  text
    .replace(LINE_MARKUP, '$1')
    .replace(EMPHASIS, '')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .reduce(
      (joined, line) =>
        joined ? `${joined}${/[.!?…:;]$/.test(joined) ? ' ' : ' · '}${line}` : line,
      '',
    )
    .replace(/[ \t]+/g, ' ');

/** First characters of the plain text, cut at a word boundary. */
export const excerpt = (body: string, maxLength = 160): string => {
  const text = flattenText(body);
  if (text.length <= maxLength) return text;
  // Never end on the first half of a surrogate pair (an emoji): it shows as a broken character.
  const end = /[\uD800-\uDBFF]/.test(text.charAt(maxLength - 1)) ? maxLength - 1 : maxLength;
  const cut = text.slice(0, end);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
};

export const wordCount = (body: string): number => {
  const text = plainText(body);
  return text ? text.split(/\s+/u).filter(Boolean).length : 0;
};
