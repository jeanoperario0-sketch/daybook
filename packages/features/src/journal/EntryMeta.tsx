import {
  normalizeTagName,
  type JournalCategoryId,
  type JournalCategory,
  type JournalTag,
} from '@daybook/core';

import { X } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';
import { CategoryPicker as SharedCategoryPicker } from '../shared/CategoryPicker';
import { chipInput } from '../shared/styles';
import { useJournal } from '../shared/use-journal-query';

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
  return (
    <SharedCategoryPicker
      value={value}
      categories={categories}
      onChange={onChange}
      onCreate={(name) => journal.createCategory(name)}
    />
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
