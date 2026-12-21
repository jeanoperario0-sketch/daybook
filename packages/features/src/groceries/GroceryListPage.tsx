import {
  createId,
  parseLocalDate,
  parseMoney,
  parseQuantity,
  formatQuantity,
  type GroceryCategory,
  type GroceryItem,
  type GroceryListId,
  type GroceryListSummary,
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@daybook/ui';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Copy,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { fromLocalDate } from '../journal/dates';
import { CategoryPicker } from '../shared/CategoryPicker';
import { tapHaptic } from '../shared/celebrations';
import { InkTick } from '../shared/delight';
import { EmptyState, ErrorState, LoadingLines } from '../shared/states';
import { field, fieldLabel, plural, sectionLabel } from '../shared/styles';
import { useToast } from '../shared/toaster';
import { useGroceries, useGroceryQuery } from '../shared/use-journal-query';
import { BudgetMeter } from './BudgetMeter';
import {
  COMMON_CURRENCIES,
  formatStamp,
  itemTotal,
  money,
  moneyField,
  quantityText,
} from './format';

type Filter = 'all' | 'to-buy' | 'purchased';
const plannedFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

function ListSettings({
  list,
  open,
  onOpenChange,
}: {
  list: GroceryListSummary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const groceries = useGroceries();
  const toast = useToast();
  const [name, setName] = useState(list.name);
  const [budget, setBudget] = useState(moneyField(list.budgetMinor, list.currency));
  const [currency, setCurrency] = useState(list.currency);
  const [plannedFor, setPlannedFor] = useState<string>(list.plannedFor ?? '');
  const [error, setError] = useState<string | null>(null);
  const ids = { name: useId(), budget: useId(), currency: useId(), planned: useId() };
  const currencies = COMMON_CURRENCIES.includes(list.currency as never)
    ? COMMON_CURRENCIES
    : [list.currency, ...COMMON_CURRENCIES];

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const budgetMinor = budget.trim() ? parseMoney(budget, currency) : null;
    if (budgetMinor === undefined)
      return setError('Enter the budget as an amount, such as 80 or 79.50.');
    const result = await groceries.updateList(list.id, list.version, {
      name,
      budgetMinor,
      currency,
      plannedFor: parseLocalDate(plannedFor) ?? null,
    });
    if (!result.ok) return setError(result.error.message);
    toast({ message: 'List saved.' });
    onOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-96">
        <SheetHeader>
          <SheetTitle>List settings</SheetTitle>
          <SheetDescription>Name, budget and shopping day.</SheetDescription>
        </SheetHeader>
        <form onSubmit={(event) => void save(event)} className="grid gap-4 p-5" noValidate>
          <div>
            <label htmlFor={ids.name} className={fieldLabel}>
              Name
            </label>
            <input
              id={ids.name}
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
              className={cn(field, 'w-full')}
            />
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-3">
            <div>
              <label htmlFor={ids.budget} className={fieldLabel}>
                Budget
              </label>
              <input
                id={ids.budget}
                value={budget}
                inputMode="decimal"
                placeholder="No budget"
                onChange={(event) => setBudget(event.target.value)}
                className={cn(field, 'w-full font-mono placeholder:font-sans')}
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
                {currencies.map((code) => (
                  <option key={code}>{code}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor={ids.planned} className={fieldLabel}>
              Shopping day
            </label>
            <input
              id={ids.planned}
              type="date"
              value={plannedFor}
              onChange={(event) => setPlannedFor(event.target.value)}
              className={cn(field, 'w-full')}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              The list shows on this day in the calendar.
            </p>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit">Save list</Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function ItemEditor({
  item,
  currency,
  categories,
  onClose,
}: {
  item: GroceryItem;
  currency: string;
  categories: readonly GroceryCategory[];
  onClose: () => void;
}) {
  const groceries = useGroceries();
  const toast = useToast();
  const [name, setName] = useState(item.name);
  const [categoryId, setCategoryId] = useState(item.categoryId);
  const [quantity, setQuantity] = useState(formatQuantity(item.quantityMilli));
  const [unit, setUnit] = useState(item.unit);
  const [price, setPrice] = useState(moneyField(item.unitPriceMinor, currency));
  const [notes, setNotes] = useState(item.notes);
  const [error, setError] = useState<string | null>(null);
  const ids = {
    name: useId(),
    quantity: useId(),
    unit: useId(),
    price: useId(),
    notes: useId(),
  };

  const quantityMilli = parseQuantity(quantity);
  const unitPriceMinor = price.trim() ? parseMoney(price, currency) : null;
  const preview =
    quantityMilli !== undefined && unitPriceMinor !== undefined && unitPriceMinor !== null
      ? itemTotal({ quantityMilli, unitPriceMinor })
      : null;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (quantityMilli === undefined) return setError('Enter a quantity, such as 2 or 1.5.');
    if (unitPriceMinor === undefined)
      return setError('Enter the price as an amount, such as 2.49.');
    const result = await groceries.updateItem(item.id, item.version, {
      name,
      categoryId,
      quantityMilli,
      unit,
      unitPriceMinor,
      notes,
    });
    if (!result.ok) return setError(result.error.message);
    onClose();
  };

  const remove = async () => {
    const result = await groceries.removeItem(item.id);
    if (!result.ok) return setError(result.error.message);
    onClose();
    toast({
      message: `Removed “${item.name}”.`,
      action: { label: 'Undo', run: () => void groceries.restoreItem(item.id) },
    });
  };

  return (
    <form onSubmit={(event) => void save(event)} className="grid gap-4 p-5" noValidate>
      <div>
        <label htmlFor={ids.name} className={fieldLabel}>
          Item
        </label>
        <input
          id={ids.name}
          value={name}
          maxLength={120}
          onChange={(event) => setName(event.target.value)}
          className={cn(field, 'w-full')}
        />
      </div>
      <div>
        <span aria-hidden className={fieldLabel}>
          Category
        </span>
        <CategoryPicker
          value={categoryId}
          categories={categories}
          onChange={setCategoryId}
          onCreate={(categoryName) => groceries.createCategory(categoryName)}
          className="h-10 w-full rounded-md"
        />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label htmlFor={ids.quantity} className={fieldLabel}>
            Quantity
          </label>
          <input
            id={ids.quantity}
            value={quantity}
            inputMode="decimal"
            onChange={(event) => setQuantity(event.target.value)}
            className={cn(field, 'w-full font-mono')}
          />
        </div>
        <div>
          <label htmlFor={ids.unit} className={fieldLabel}>
            Unit
          </label>
          <input
            id={ids.unit}
            value={unit}
            maxLength={20}
            placeholder="kg, pack…"
            onChange={(event) => setUnit(event.target.value)}
            className={cn(field, 'w-full placeholder:text-muted-foreground')}
          />
        </div>
        <div>
          <label htmlFor={ids.price} className={fieldLabel}>
            Price each
          </label>
          <input
            id={ids.price}
            value={price}
            inputMode="decimal"
            placeholder="—"
            onChange={(event) => setPrice(event.target.value)}
            className={cn(field, 'w-full font-mono')}
          />
        </div>
      </div>
      <p className="font-mono text-xs text-muted-foreground" aria-live="polite">
        {preview === null
          ? 'No line total without a price.'
          : `Line total ${money(preview, currency)}`}
      </p>
      <div>
        <label htmlFor={ids.notes} className={fieldLabel}>
          Notes
        </label>
        <textarea
          id={ids.notes}
          value={notes}
          rows={3}
          maxLength={2000}
          placeholder="Brand, size, aisle…"
          onChange={(event) => setNotes(event.target.value)}
          className="w-full rounded-md border bg-card p-3 text-sm text-foreground placeholder:text-muted-foreground"
        />
      </div>
      {item.purchasedAt && (
        <p className="font-mono text-xs text-muted-foreground">
          Bought {formatStamp(item.purchasedAt)}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" className="flex-1">
          Save item
        </Button>
        <Button type="button" variant="outline" onClick={() => void remove()}>
          <Trash2 aria-hidden /> Remove
        </Button>
      </div>
    </form>
  );
}

function QuickEntry({ listId }: { listId: GroceryListId }) {
  const groceries = useGroceries();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputId = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = await groceries.quickAdd(createId(), listId, text);
    setBusy(false);
    if (!result.ok) return setError(result.error.message);
    setText('');
    setError(null);
  };

  return (
    <form onSubmit={(event) => void submit(event)}>
      <label htmlFor={inputId} className="sr-only">
        Add an item
      </label>
      <div className="flex gap-2">
        <input
          id={inputId}
          value={text}
          maxLength={160}
          onChange={(event) => setText(event.target.value)}
          placeholder="Add an item, like “2 kg apples” or “eggs x12”"
          autoComplete="off"
          enterKeyHint="enter"
          className="h-12 min-w-0 flex-1 rounded-lg border bg-card px-3 text-base text-foreground placeholder:text-muted-foreground"
        />
        <Button type="submit" className="h-12" disabled={busy || !text.trim()}>
          <Plus aria-hidden /> Add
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

function ItemRow({
  item,
  currency,
  onEdit,
}: {
  item: GroceryItem;
  currency: string;
  onEdit: () => void;
}) {
  const groceries = useGroceries();
  const toast = useToast();
  const bought = item.purchasedAt !== null;
  const total = itemTotal(item);
  const [pressed, setPressed] = useState(false);
  const toggle = async () => {
    if (!bought) {
      setPressed(true);
      tapHaptic();
    }
    const result = await groceries.setPurchased(item.id, !bought);
    if (!result.ok) toast({ message: result.error.message });
  };
  return (
    <li className="grid grid-cols-[2.75rem_minmax(0,1fr)_auto_auto] items-center gap-x-2 py-1.5">
      <button
        type="button"
        role="checkbox"
        aria-checked={bought}
        aria-label={`Bought ${item.name}`}
        onClick={() => void toggle()}
        className="group/box grid size-11 place-items-center rounded-md"
      >
        <span
          aria-hidden
          onAnimationEnd={() => setPressed(false)}
          className={cn(
            'grid size-5 place-items-center rounded-[4px] border-2 border-foreground/70 transition-colors group-hover/box:border-primary',
            bought && 'border-foreground bg-foreground text-background',
            pressed && 'ink-press',
          )}
        >
          <InkTick done={bought} className="size-3.5" />
        </span>
      </button>
      <button type="button" onClick={onEdit} className="min-w-0 py-1 text-left">
        <span
          data-struck={bought}
          className={cn(
            'block w-fit max-w-full truncate ink-strike',
            bought && 'text-muted-foreground',
          )}
        >
          {item.name}
        </span>
        {item.notes && (
          <span className="block truncate text-xs text-muted-foreground">{item.notes}</span>
        )}
      </button>
      <span className="text-right font-mono text-sm text-muted-foreground tabular-nums">
        {quantityText(item)}
      </span>
      <span className="flex items-center gap-1">
        <span className="w-20 text-right font-mono text-sm tabular-nums">
          {total === null ? '—' : money(total, currency)}
        </span>
        <Button variant="ghost" size="icon" onClick={onEdit} aria-label={`Edit ${item.name}`}>
          <Pencil aria-hidden />
        </Button>
      </span>
    </li>
  );
}

function ListBody({ list }: { list: GroceryListSummary }) {
  const groceries = useGroceries();
  const toast = useToast();
  const navigate = useNavigate();
  const items = useGroceryQuery((service) => service.items(list.id), [list.id]);
  const categories = useGroceryQuery((service) => service.listCategories(), []);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [grouped, setGrouped] = useState(true);
  const [editing, setEditing] = useState<GroceryItem | null>(null);
  const [settings, setSettings] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const searchId = useId();

  const all = items.data ?? [];
  const counts = {
    all: all.length,
    'to-buy': all.filter((item) => item.purchasedAt === null).length,
    purchased: all.filter((item) => item.purchasedAt !== null).length,
  };
  const needle = search.trim().toLocaleLowerCase();
  const shown = all.filter(
    (item) =>
      (filter === 'all' || (filter === 'purchased') === (item.purchasedAt !== null)) &&
      (!needle ||
        item.name.toLocaleLowerCase().includes(needle) ||
        item.notes.toLocaleLowerCase().includes(needle)),
  );
  const categoryList = categories.data ?? [];
  const groups: { key: string; title: string; items: GroceryItem[] }[] = grouped
    ? [
        ...categoryList.map((category) => ({
          key: category.id,
          title: category.name,
          items: shown.filter((item) => item.categoryId === category.id),
        })),
        {
          key: 'none',
          title: 'No category',
          items: shown.filter(
            (item) =>
              item.categoryId === null || !categoryList.some((c) => c.id === item.categoryId),
          ),
        },
      ].filter((group) => group.items.length > 0)
    : [{ key: 'all', title: 'Items', items: shown }];

  const duplicate = async () => {
    const id = createId<'grocery-list'>() as GroceryListId;
    const result = await groceries.duplicateList(list, id);
    if (!result.ok) return toast({ message: result.error.message });
    toast({ message: `Made “${result.value.name}”, with every item to buy again.` });
    void navigate(`/groceries/${id}`);
  };

  const archive = async (archived: boolean) => {
    const result = await groceries.setArchived(list.id, archived);
    if (!result.ok) return toast({ message: result.error.message });
    toast({
      message: archived
        ? `Moved “${list.name}” to shopping history.`
        : `“${list.name}” is back in use.`,
      action: { label: 'Undo', run: () => void groceries.setArchived(list.id, !archived) },
    });
  };

  const remove = async () => {
    const result = await groceries.removeList(list.id);
    if (!result.ok) return toast({ message: result.error.message });
    toast({
      message: `Deleted “${list.name}”.`,
      action: { label: 'Undo', run: () => void groceries.restoreList(list.id) },
    });
    void navigate('/groceries', { replace: true });
  };

  return (
    <div className="w-full max-w-5xl">
      <Button asChild variant="ghost" className="-ml-3">
        <Link to="/groceries">
          <ArrowLeft aria-hidden /> Groceries
        </Link>
      </Button>

      <header className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-4xl leading-tight break-words md:text-5xl">
            {list.name}
          </h1>
          <p className="mt-2 font-mono text-sm text-muted-foreground">
            {[
              plural(list.itemCount, 'item', 'items'),
              `${list.purchasedCount} bought`,
              list.plannedFor ? plannedFormat.format(fromLocalDate(list.plannedFor)) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setSettings(true)}>
            <Settings2 aria-hidden /> Edit list
          </Button>
          <Button variant="outline" onClick={() => void duplicate()}>
            <Copy aria-hidden /> Duplicate
          </Button>
          {list.archivedAt ? (
            <Button variant="outline" onClick={() => void archive(false)}>
              <ArchiveRestore aria-hidden /> Restore
            </Button>
          ) : (
            <Button variant="outline" onClick={() => void archive(true)}>
              <Archive aria-hidden /> Archive
            </Button>
          )}
          <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
            <Trash2 aria-hidden /> Delete
          </Button>
        </div>
      </header>

      {list.archivedAt && (
        <p className="mt-6 rounded-lg border border-dashed p-4 text-sm">
          In shopping history since {formatStamp(list.archivedAt)}. Restore it to shop from it
          again, or duplicate it for a new trip.
        </p>
      )}

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-14">
        <div className="grid content-start gap-5">
          <QuickEntry listId={list.id} />

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Show"
              className="inline-flex rounded-md border bg-card p-0.5"
            >
              {(['all', 'to-buy', 'purchased'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                  className={cn(
                    'rounded-[5px] px-3 py-1.5 text-sm',
                    filter === value
                      ? 'bg-foreground text-background'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {value === 'all' ? 'All' : value === 'to-buy' ? 'To buy' : 'Bought'}{' '}
                  <span className="font-mono tabular-nums">{counts[value]}</span>
                </button>
              ))}
            </div>
            <div className="relative min-w-40 flex-1">
              <label htmlFor={searchId} className="sr-only">
                Search items
              </label>
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <input
                id={searchId}
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search items"
                className={cn(field, 'w-full pl-8 placeholder:text-muted-foreground')}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={grouped}
                onChange={(event) => setGrouped(event.target.checked)}
                className="size-4 accent-[var(--ribbon)]"
              />
              Group by category
            </label>
          </div>

          <div aria-busy={items.status === 'loading'}>
            {items.status === 'error' ? (
              <ErrorState message="Items could not be loaded." onRetry={items.retry} />
            ) : !items.data ? (
              <LoadingLines />
            ) : all.length === 0 ? (
              <EmptyState title="This list is empty." art="groceries">
                Type an item above and press Enter. A number in front sets the quantity.
              </EmptyState>
            ) : shown.length === 0 ? (
              <EmptyState title="No items match." art="search" />
            ) : (
              <div className="grid gap-6">
                {groups.map((group) => (
                  <section key={group.key} aria-label={group.title}>
                    {grouped && (
                      <h2 className={cn(sectionLabel, 'flex justify-between')}>
                        <span>{group.title}</span>
                        <span className="tabular-nums">{group.items.length}</span>
                      </h2>
                    )}
                    <ul className="mt-1 divide-y border-y">
                      {group.items.map((item) => (
                        <ItemRow
                          key={item.id}
                          item={item}
                          currency={list.currency}
                          onEdit={() => setEditing(item)}
                        />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>

        <aside
          aria-labelledby="list-budget"
          className="content-start lg:sticky lg:top-6 lg:self-start"
        >
          <h2 id="list-budget" className={sectionLabel}>
            Budget
          </h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
            {[
              ['Estimated', list.estimatedMinor],
              ['Bought', list.purchasedMinor],
              ['Still to buy', list.remainingMinor],
              ['Budget', list.budgetMinor],
            ].map(([label, value]) => (
              <div key={label as string}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="font-mono text-xl tabular-nums">
                  {value === null ? '—' : money(value as number, list.currency)}
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-5">
            <BudgetMeter totals={list} budgetMinor={list.budgetMinor} currency={list.currency} />
          </div>
          {list.budgetMinor === null && (
            <Button variant="link" className="mt-2 h-auto p-0" onClick={() => setSettings(true)}>
              Set a budget
            </Button>
          )}
        </aside>
      </div>

      <ListSettings
        key={`${list.id}:${list.version}`}
        list={list}
        open={settings}
        onOpenChange={setSettings}
      />

      <Sheet open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <SheetContent side="right" className="w-96">
          <SheetHeader>
            <SheetTitle>Edit item</SheetTitle>
            <SheetDescription>Quantity, price and where it sits on the list.</SheetDescription>
          </SheetHeader>
          {editing && (
            <ItemEditor
              key={editing.id}
              item={editing}
              currency={list.currency}
              categories={categoryList}
              onClose={() => setEditing(null)}
            />
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete this list?</AlertDialogTitle>
          <AlertDialogDescription>
            “{list.name}” and its {plural(list.itemCount, 'item', 'items')} are deleted. You can
            undo this until Daybook is next unlocked. To keep it as history, archive it instead.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep list</AlertDialogCancel>
            <AlertDialogAction destructive onClick={() => void remove()}>
              Delete list
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** `/groceries/:listId`: one shopping list. */
export default function GroceryListPage() {
  const { listId } = useParams();
  const list = useGroceryQuery((groceries) => groceries.getList(listId as GroceryListId), [listId]);
  if (list.status === 'error') {
    return <ErrorState message="This list could not be loaded." onRetry={list.retry} />;
  }
  if (!list.data) {
    if (list.status === 'loading') return <LoadingLines className="w-full max-w-5xl" />;
    return (
      <div className="w-full max-w-2xl">
        <h1 className="font-display text-3xl">List not found</h1>
        <p className="mt-2 text-muted-foreground">It may have been deleted.</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/groceries">Back to Groceries</Link>
        </Button>
      </div>
    );
  }
  return <ListBody list={list.data} />;
}
