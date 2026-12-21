import {
  normalizeTagName,
  type JournalCategoryId,
  type JournalCategory,
  type JournalTag,
} from '@daybook/core';
import { Button } from '@daybook/ui';
import { X } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';
import { useJournal } from '../shared/use-journal-query';

const NEW_CATEGORY = '__new__';
const NONE = '';

const chipInput =
  'h-9 rounded-full border bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground';

export function CategoryPicker({
  value,
  categories,
  onChange,
}: {
  value: JournalCategoryId | null;
  categories: readonly JournalCategory[];
  onChange: (id: JournalCategoryId | null) => void;
}) {
  const journal = useJournal();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selectId = useId();
  const inputId = useId();

  const add = async () => {
    if (busy) return;
    setBusy(true);
    const result = await journal.createCategory(name);
    setBusy(false);
    if (!result.ok) return setError(result.error.message);
    onChange(result.value.id);
    setAdding(false);
    setName('');
    setError(null);
  };

  if (adding) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={inputId} className="sr-only">
          New category name
        </label>
        <input
          id={inputId}
          autoFocus
          value={name}
          maxLength={40}
          placeholder="Category name"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void add();
            }
            if (event.key === 'Escape') setAdding(false);
          }}
          className={chipInput}
        />
        <Button size="sm" onClick={() => void add()} disabled={busy || !name.trim()}>
          Add category
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
          Cancel
        </Button>
        {error && (
          <p role="alert" className="w-full text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <>
      <label htmlFor={selectId} className="sr-only">
        Category
      </label>
      <select
        id={selectId}
        value={value ?? NONE}
        onChange={(event) => {
          if (event.target.value === NEW_CATEGORY) return setAdding(true);
          onChange((event.target.value || null) as JournalCategoryId | null);
        }}
        className={`${chipInput} pr-8`}
      >
        <option value={NONE}>No category</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
        <option value={NEW_CATEGORY}>New category…</option>
      </select>
    </>
  );
}

export function TagInput({
  value,
  suggestions,
  onChange,
}: {
  value: readonly string[];
  suggestions: readonly JournalTag[];
  onChange: (tags: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const inputId = useId();
  const listId = useId();

  const commit = (raw: string) => {
    const name = normalizeTagName(raw);
    setDraft('');
    if (!name || value.some((tag) => tag.toLocaleLowerCase() === name.toLocaleLowerCase())) return;
    onChange([...value, name]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      commit(draft);
    } else if (event.key === 'Backspace' && draft === '' && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ul className="contents" aria-label="Tags">
        {value.map((tag) => (
          <li
            key={tag}
            className="flex h-9 items-center gap-1 rounded-full bg-secondary pr-1 pl-3 text-sm"
          >
            <span>#{tag}</span>
            <button
              type="button"
              onClick={() => onChange(value.filter((item) => item !== tag))}
              className="grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden />
              <span className="sr-only">Remove tag {tag}</span>
            </button>
          </li>
        ))}
      </ul>
      <label htmlFor={inputId} className="sr-only">
        Add a tag
      </label>
      <input
        id={inputId}
        value={draft}
        list={listId}
        maxLength={40}
        placeholder={value.length ? 'Add tag' : 'Add tags'}
        onChange={(event) => {
          const next = event.target.value;
          if (next.endsWith(',')) commit(next.slice(0, -1));
          else setDraft(next);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => draft && commit(draft)}
        className={`${chipInput} w-32`}
      />
      <datalist id={listId}>
        {suggestions
          .filter((tag) => !value.includes(tag.name))
          .map((tag) => (
            <option key={tag.id} value={tag.name} />
          ))}
      </datalist>
    </div>
  );
}
