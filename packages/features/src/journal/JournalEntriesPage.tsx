import { parseLocalDate, type JournalCategoryId, type JournalTagId } from '@daybook/core';
import type { JournalEntrySummary, JournalQuery } from '@daybook/repositories';
import { Button, cn } from '@daybook/ui';
import { ArrowLeft, Search, SlidersHorizontal, Star, X } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { EmptyState, ErrorState, LoadingLines } from '../shared/states';
import { useJournalQuery } from '../shared/use-journal-query';
import { fromLocalDate, monthKey, monthYear } from './dates';
import { EntryList } from './EntryList';

const PAGE = 50;

const field = 'h-10 rounded-md border bg-card px-3 text-sm text-foreground';
const fieldLabel =
  'mb-1 block font-mono text-[0.6875rem] tracking-widest text-muted-foreground uppercase';

/** Groups consecutive entries by month, keeping the sort order. */
const byMonth = (entries: readonly JournalEntrySummary[]) => {
  const groups: { key: string; entries: JournalEntrySummary[] }[] = [];
  for (const entry of entries) {
    const key = monthKey(entry.entryDate);
    const last = groups.at(-1);
    if (last?.key === key) last.entries.push(entry);
    else groups.push({ key, entries: [entry] });
  }
  return groups;
};

/** `/journal/entries`: every entry, with search, filters and sorting kept in the address. */
export default function JournalEntriesPage() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get('q') ?? '');
  const [limit, setLimit] = useState(PAGE);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const ids = {
    search: useId(),
    from: useId(),
    to: useId(),
    category: useId(),
    tag: useId(),
    sort: useId(),
  };

  const query = useMemo((): JournalQuery => {
    const from = parseLocalDate(params.get('from') ?? '');
    const to = parseLocalDate(params.get('to') ?? '');
    const category = params.get('category');
    const tags = params.getAll('tag');
    return {
      ...(params.get('q') ? { text: params.get('q')! } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(category ? { categoryId: category as JournalCategoryId } : {}),
      ...(tags.length ? { tagIds: tags as JournalTagId[] } : {}),
      ...(params.get('favorites') === '1' ? { favoritesOnly: true } : {}),
      sort: params.get('sort') === 'oldest' ? 'oldest' : 'newest',
    };
  }, [params]);

  const update = (change: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(params);
    change(next);
    setLimit(PAGE);
    setParams(next, { replace: true });
  };
  const setParam = (key: string, value: string | null) =>
    update((next) => (value ? next.set(key, value) : next.delete(key)));

  // Search as the person types, after a short pause.
  useEffect(() => {
    if (text === (params.get('q') ?? '')) return;
    const timer = setTimeout(() => setParam('q', text.trim() || null), 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const results = useJournalQuery((journal) => journal.search({ ...query, limit }), [query, limit]);
  const categories = useJournalQuery((journal) => journal.listCategories(), []);
  const tags = useJournalQuery((journal) => journal.listTags(), []);

  const selectedTags = params.getAll('tag');
  const activeFilters =
    (query.from ? 1 : 0) +
    (query.to ? 1 : 0) +
    (query.categoryId ? 1 : 0) +
    selectedTags.length +
    (query.favoritesOnly ? 1 : 0);
  const hasCriteria = activeFilters > 0 || !!query.text;

  return (
    <div className="w-full max-w-3xl">
      <Button asChild variant="ghost" className="-ml-3">
        <Link to="/journal">
          <ArrowLeft aria-hidden /> Journal
        </Link>
      </Button>
      <h1 className="mt-4 font-display text-4xl leading-tight md:text-5xl">Entries</h1>

      <div role="search" className="mt-6">
        <label htmlFor={ids.search} className="sr-only">
          Search titles and text
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <input
            id={ids.search}
            type="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Search titles and text"
            autoComplete="off"
            className="h-12 w-full rounded-lg border bg-card pr-3 pl-11 text-base text-foreground"
          />
        </div>

        <div className="mt-3 flex items-center gap-2 md:hidden">
          <Button
            variant="outline"
            size="sm"
            aria-expanded={filtersOpen}
            aria-controls="journal-filters"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal aria-hidden /> Filters{activeFilters ? ` (${activeFilters})` : ''}
          </Button>
        </div>

        <div
          id="journal-filters"
          className={cn(
            'mt-3 grid-cols-2 gap-3 sm:grid-cols-3 md:grid md:grid-cols-[auto_auto_1fr_1fr_auto]',
            filtersOpen ? 'grid' : 'hidden',
          )}
        >
          <div>
            <label htmlFor={ids.from} className={fieldLabel}>
              From
            </label>
            <input
              id={ids.from}
              type="date"
              value={query.from ?? ''}
              max={query.to}
              onChange={(event) => setParam('from', event.target.value || null)}
              className={cn(field, 'w-full')}
            />
          </div>
          <div>
            <label htmlFor={ids.to} className={fieldLabel}>
              To
            </label>
            <input
              id={ids.to}
              type="date"
              value={query.to ?? ''}
              min={query.from}
              onChange={(event) => setParam('to', event.target.value || null)}
              className={cn(field, 'w-full')}
            />
          </div>
          <div>
            <label htmlFor={ids.category} className={fieldLabel}>
              Category
            </label>
            <select
              id={ids.category}
              value={query.categoryId ?? ''}
              onChange={(event) => setParam('category', event.target.value || null)}
              className={cn(field, 'w-full')}
            >
              <option value="">Any category</option>
              {(categories.data ?? []).map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={ids.tag} className={fieldLabel}>
              Tag
            </label>
            <select
              id={ids.tag}
              value=""
              onChange={(event) =>
                event.target.value && update((next) => next.append('tag', event.target.value))
              }
              className={cn(field, 'w-full')}
            >
              <option value="">{selectedTags.length ? 'Add another tag' : 'Any tag'}</option>
              {(tags.data ?? [])
                .filter((tag) => !selectedTags.includes(tag.id))
                .map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    #{tag.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label htmlFor={ids.sort} className={fieldLabel}>
              Order
            </label>
            <select
              id={ids.sort}
              value={query.sort}
              onChange={(event) =>
                setParam('sort', event.target.value === 'oldest' ? 'oldest' : null)
              }
              className={cn(field, 'w-full')}
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </div>
          <div className="col-span-full flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              aria-pressed={!!query.favoritesOnly}
              onClick={() => setParam('favorites', query.favoritesOnly ? null : '1')}
              className={cn(query.favoritesOnly && 'border-primary text-primary')}
            >
              <Star className={cn(query.favoritesOnly && 'fill-primary')} aria-hidden /> Favorites
              only
            </Button>
            {selectedTags.map((id) => {
              const name = tags.data?.find((tag) => tag.id === id)?.name ?? 'tag';
              return (
                <Button
                  key={id}
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    update((next) => {
                      const rest = next.getAll('tag').filter((tag) => tag !== id);
                      next.delete('tag');
                      for (const tag of rest) next.append('tag', tag);
                    })
                  }
                >
                  #{name} <X aria-hidden />
                  <span className="sr-only">Remove tag filter</span>
                </Button>
              );
            })}
            {hasCriteria && (
              <Button
                variant="link"
                size="sm"
                onClick={() => {
                  setText('');
                  setLimit(PAGE);
                  setParams(params.get('sort') ? { sort: params.get('sort')! } : {}, {
                    replace: true,
                  });
                }}
              >
                Clear search and filters
              </Button>
            )}
          </div>
        </div>
      </div>

      <section
        className="mt-8"
        aria-busy={results.status === 'loading'}
        aria-labelledby="journal-results"
      >
        <h2
          id="journal-results"
          className="font-mono text-xs tracking-widest text-muted-foreground uppercase"
          aria-live="polite"
        >
          {results.data
            ? `${results.data.total.toLocaleString()} ${results.data.total === 1 ? 'entry' : 'entries'}`
            : 'Loading entries'}
        </h2>
        <div className="mt-3">
          {results.status === 'error' ? (
            <ErrorState message="Entries could not be loaded." onRetry={results.retry} />
          ) : !results.data ? (
            <LoadingLines lines={4} />
          ) : results.data.total === 0 ? (
            hasCriteria ? (
              <EmptyState title="No entries match." art="search">
                Try fewer words, or clear some filters.
              </EmptyState>
            ) : (
              <EmptyState title="No entries yet." art="journal">
                <Link to="/journal/new" className="font-bold text-primary hover:underline">
                  Write your first entry
                </Link>
              </EmptyState>
            )
          ) : (
            <div className="grid gap-8">
              {byMonth(results.data.entries).map((group) => {
                const label = monthYear.format(fromLocalDate(group.entries[0]!.entryDate));
                return (
                  <section key={group.key} aria-label={label}>
                    <h3 className="mb-1 font-mono text-xs tracking-widest text-primary uppercase">
                      {label}
                    </h3>
                    <EntryList
                      entries={group.entries}
                      categories={categories.data ?? []}
                      label={label}
                    />
                  </section>
                );
              })}
              {results.data.entries.length < results.data.total && (
                <Button
                  variant="outline"
                  onClick={() => setLimit((value) => value + PAGE)}
                  className="justify-self-start"
                >
                  Show more entries
                </Button>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
