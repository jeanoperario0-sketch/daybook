import type { ServiceResult } from '@daybook/application';
import { Button, cn } from '@daybook/ui';
import { useId, useState } from 'react';
import { chipInput } from './styles';

const NEW_CATEGORY = '__new__';
const NONE = '';

/**
 * A category select with a "New category…" choice that turns into a name
 * field. Works for any module's categories.
 */
export function CategoryPicker<Id extends string>({
  value,
  categories,
  onChange,
  onCreate,
  label = 'Category',
  noneLabel = 'No category',
  className,
}: {
  value: Id | null;
  categories: readonly { readonly id: Id; readonly name: string }[];
  onChange: (id: Id | null) => void;
  /** Creates (or finds) a category by name. */
  onCreate: (name: string) => Promise<ServiceResult<{ readonly id: Id }>>;
  label?: string;
  noneLabel?: string;
  className?: string;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selectId = useId();
  const inputId = useId();

  const add = async () => {
    if (busy) return;
    setBusy(true);
    const result = await onCreate(name);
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
        {label}
      </label>
      <select
        id={selectId}
        value={value ?? NONE}
        onChange={(event) => {
          if (event.target.value === NEW_CATEGORY) return setAdding(true);
          onChange((event.target.value || null) as Id | null);
        }}
        className={cn(chipInput, 'pr-8', className)}
      >
        <option value={NONE}>{noneLabel}</option>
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
