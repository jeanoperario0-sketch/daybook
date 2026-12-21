import { createId, parseMoney, type GroceryListId, type GroceryListSummary } from '@daybook/core';
import { Button, cn } from '@daybook/ui';
import { Plus } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { fromLocalDate } from '../journal/dates';
import { EmptyState, ErrorState, LoadingLines } from '../shared/states';
import { field, fieldLabel, plural, sectionLabel } from '../shared/styles';
import { useGroceries, useGroceryQuery } from '../shared/use-journal-query';
import { BudgetMeter } from './BudgetMeter';
import { COMMON_CURRENCIES, formatStamp, money } from './format';
import { groceriesModule } from './module';

const planned = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

function NewListForm({ defaultCurrency }: { defaultCurrency: string }) {
  const groceries = useGroceries();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [budget, setBudget] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = { name: useId(), budget: useId(), currency: useId() };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const budgetMinor = budget.trim() ? parseMoney(budget, currency) : null;
    if (budgetMinor === undefined)
      return setError('Enter the budget as an amount, such as 80 or 79.50.');
    setBusy(true);
    const id = createId<'grocery-list'>() as GroceryListId;
    const result = await groceries.createList(id, {
      name,
      budgetMinor,
      currency,
      plannedFor: null,
    });
    setBusy(false);
    if (!result.ok) return setError(result.error.message);
    void navigate(`/groceries/${id}`);
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="rounded-xl border bg-card p-4"
      noValidate
    >
      <h2 className="font-bold">New list</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem_6.5rem_auto] sm:items-end">
        <div>
          <label htmlFor={ids.name} className={fieldLabel}>
            Name
          </label>
          <input
            id={ids.name}
            value={name}
            maxLength={80}
            placeholder="Weekly shop"
            onChange={(event) => setName(event.target.value)}
            className={cn(field, 'w-full placeholder:text-muted-foreground')}
          />
        </div>
        <div>
          <label htmlFor={ids.budget} className={fieldLabel}>
            Budget
          </label>
          <input
            id={ids.budget}
            value={budget}
            inputMode="decimal"
            placeholder="Optional"
            onChange={(event) => setBudget(event.target.value)}
            className={cn(
              field,
              'w-full font-mono placeholder:font-sans placeholder:text-muted-foreground',
            )}
          />
        </div>
        <div>
          <label htmlFor={ids.currency} className={fieldLabel}>
            Currency
          </label>
          <select
            id={ids.currency}
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
            className={cn(field, 'w-full')}
          >
            {COMMON_CURRENCIES.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        </div>
        <Button type="submit" disabled={busy || !name.trim()}>
          <Plus aria-hidden /> Create list
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

function ListCard({ list }: { list: GroceryListSummary }) {
  return (
    <li>
      <Link
        to={`/groceries/${list.id}`}
        className="group block h-full rounded-xl border bg-card p-4 transition-colors hover:border-foreground/40"
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate font-display text-xl group-hover:underline group-hover:decoration-primary group-hover:underline-offset-4">
            {list.name}
          </span>
          {list.plannedFor && (
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              {planned.format(fromLocalDate(list.plannedFor))}
            </span>
          )}
        </span>
        <span className="mt-1 block font-mono text-xs text-muted-foreground">
          {list.itemCount === 0
            ? 'No items yet'
            : `${list.purchasedCount} of ${plural(list.itemCount, 'item', 'items')} bought`}
        </span>
        <span className="mt-4 block">
          <BudgetMeter
            totals={list}
            budgetMinor={list.budgetMinor}
            currency={list.currency}
            compact
          />
        </span>
      </Link>
    </li>
  );
}

/** `/groceries`: the lists in use, a new list, and the shopping history. */
export default function GroceriesHomePage() {
  const active = useGroceryQuery((groceries) => groceries.listActive(), []);
  const history = useGroceryQuery((groceries) => groceries.listHistory(50), []);
  // New lists use the currency of the latest list; nothing is kept outside the encrypted database.
  const defaultCurrency = active.data?.[0]?.currency ?? history.data?.[0]?.currency ?? 'USD';

  return (
    <div className="w-full max-w-6xl">
      <header className="mb-8">
        <h1 className="font-display text-4xl leading-tight md:text-5xl">{groceriesModule.title}</h1>
        <p className="mt-2 font-mono text-sm text-muted-foreground" aria-live="polite">
          {active.data && history.data
            ? `${plural(active.data.length, 'list', 'lists')} in use · ${history.data.length} in history`
            : ' '}
        </p>
      </header>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
        <div className="grid content-start gap-8">
          <NewListForm key={defaultCurrency} defaultCurrency={defaultCurrency} />
          <section aria-labelledby="groceries-active">
            <h2 id="groceries-active" className={cn(sectionLabel, 'mb-3')}>
              Lists in use
            </h2>
            {active.status === 'error' ? (
              <ErrorState message="Your lists could not be loaded." onRetry={active.retry} />
            ) : !active.data ? (
              <LoadingLines lines={2} />
            ) : active.data.length === 0 ? (
              <EmptyState title="No lists yet." art="groceries">
                Name a list above to start. Lists stay on this device, encrypted.
              </EmptyState>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2" aria-label="Lists in use">
                {active.data.map((list) => (
                  <ListCard key={list.id} list={list} />
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside aria-labelledby="groceries-history">
          <h2 id="groceries-history" className={cn(sectionLabel, 'mb-3')}>
            Shopping history
          </h2>
          {history.status === 'error' ? (
            <ErrorState message="Shopping history could not be loaded." onRetry={history.retry} />
          ) : !history.data ? (
            <LoadingLines lines={2} />
          ) : history.data.length === 0 ? (
            <EmptyState title="No finished lists.">
              When a shop is done, archive its list. It moves here with what you spent.
            </EmptyState>
          ) : (
            <ul className="divide-y border-y" aria-label="Shopping history">
              {history.data.map((list) => (
                <li key={list.id}>
                  <Link
                    to={`/groceries/${list.id}`}
                    className="group grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-3"
                  >
                    <span className="truncate font-bold group-hover:underline">{list.name}</span>
                    <span className="font-mono text-sm tabular-nums">
                      {money(list.purchasedMinor, list.currency)}
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {list.archivedAt && formatStamp(list.archivedAt)}
                    </span>
                    <span className="text-right font-mono text-xs text-muted-foreground">
                      {list.purchasedCount} of {list.itemCount} bought
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
