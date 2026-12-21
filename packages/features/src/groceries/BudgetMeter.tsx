import { budgetUse, type GroceryTotals } from '@daybook/core';
import { cn } from '@daybook/ui';
import { TriangleAlert } from 'lucide-react';
import { money } from './format';

/** Diagonal hatching in the current text colour: "still to buy", distinct from solid "bought" without relying on colour. */
const HATCH = {
  backgroundImage: 'repeating-linear-gradient(135deg, currentColor 0 1.5px, transparent 1.5px 5px)',
};

interface BudgetMeterProps {
  totals: Pick<
    GroceryTotals,
    'estimatedMinor' | 'purchasedMinor' | 'remainingMinor' | 'unpricedCount'
  >;
  budgetMinor: number | null;
  currency: string;
  /** A thinner bar with a one-line caption, for list cards. */
  compact?: boolean;
}

/**
 * The budget rule: solid ink for what is already bought, hatched ink for the
 * estimate still to buy, and a tick where the budget ends. Past the tick the
 * bar is marked as over budget, and the warning is also written out.
 */
export function BudgetMeter({ totals, budgetMinor, currency, compact = false }: BudgetMeterProps) {
  const { estimatedMinor, purchasedMinor, remainingMinor, unpricedCount } = totals;
  const scale = Math.max(budgetMinor ?? 0, estimatedMinor, 1);
  const pct = (value: number) => `${(value / scale) * 100}%`;
  const over = budgetMinor !== null && estimatedMinor > budgetMinor;
  const use = budgetUse(estimatedMinor, budgetMinor);
  const usePercent = use === null ? null : Math.round(use / 100);
  const summary =
    budgetMinor === null
      ? `${money(estimatedMinor, currency)} estimated, ${money(purchasedMinor, currency)} bought`
      : `${money(estimatedMinor, currency)} estimated of a ${money(budgetMinor, currency)} budget, ${money(purchasedMinor, currency)} bought`;

  return (
    <div>
      <div
        role="img"
        aria-label={summary}
        className={cn('relative', compact ? 'h-2' : 'h-3', budgetMinor !== null && 'mb-1')}
      >
        <div className="absolute inset-0 rounded-full bg-muted" />
        {over && (
          <div
            aria-hidden
            className="absolute inset-y-0 right-0 rounded-r-full bg-destructive/20"
            style={{ left: pct(budgetMinor) }}
          />
        )}
        <div className="absolute inset-0 flex overflow-hidden rounded-full">
          {purchasedMinor > 0 && (
            <div
              className="h-full shrink-0 bg-foreground"
              style={{ width: pct(purchasedMinor) }}
              title={`Bought: ${money(purchasedMinor, currency)}`}
            />
          )}
          {remainingMinor > 0 && (
            <div
              className={cn('h-full shrink-0 text-foreground/70', purchasedMinor > 0 && 'ml-0.5')}
              style={{ ...HATCH, width: pct(remainingMinor) }}
              title={`Still to buy: ${money(remainingMinor, currency)}`}
            />
          )}
        </div>
        {budgetMinor !== null && (
          <div
            aria-hidden
            className={cn(
              'absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full',
              over ? 'bg-destructive' : 'bg-foreground',
            )}
            style={{ left: pct(budgetMinor) }}
            title={`Budget: ${money(budgetMinor, currency)}`}
          />
        )}
      </div>

      {compact ? (
        <p className="mt-2 flex justify-between gap-2 font-mono text-xs text-muted-foreground">
          <span>{money(estimatedMinor, currency)} est.</span>
          <span className={cn(over && 'font-bold text-destructive')}>
            {budgetMinor === null
              ? 'No budget'
              : over
                ? `Over by ${money(estimatedMinor - budgetMinor, currency)}`
                : `${usePercent}% of ${money(budgetMinor, currency)}`}
          </span>
        </p>
      ) : (
        <>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Key">
            <li className="flex items-center gap-2">
              <span aria-hidden className="h-2.5 w-4 rounded-sm bg-foreground" />
              Bought{' '}
              <span className="font-mono tabular-nums">{money(purchasedMinor, currency)}</span>
            </li>
            <li className="flex items-center gap-2">
              <span
                aria-hidden
                className="h-2.5 w-4 rounded-sm border border-foreground/40 text-foreground/70"
                style={HATCH}
              />
              Still to buy{' '}
              <span className="font-mono tabular-nums">{money(remainingMinor, currency)}</span>
            </li>
            {budgetMinor !== null && (
              <li className="flex items-center gap-2">
                <span aria-hidden className="h-3 w-0.5 rounded-full bg-foreground" />
                Budget{' '}
                <span className="font-mono tabular-nums">{money(budgetMinor, currency)}</span>
              </li>
            )}
          </ul>
          {over ? (
            <p
              role="status"
              className="mt-3 flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
              <span>
                <strong>Over budget.</strong> The estimate is{' '}
                {money(estimatedMinor - budgetMinor, currency)} more than your budget
                {/* A zero budget has no meaningful share: leave the percentage out. */}
                {Number.isFinite(usePercent) ? ` (${usePercent}%)` : ''}. Remove items or raise the
                budget.
              </span>
            </p>
          ) : (
            usePercent !== null && (
              <p className="mt-2 font-mono text-xs text-muted-foreground">
                Estimate uses {usePercent}% of the budget
              </p>
            )
          )}
          {unpricedCount > 0 && (
            <p className="mt-1 font-mono text-xs text-muted-foreground">
              {unpricedCount === 1
                ? '1 item has no price yet and is not counted.'
                : `${unpricedCount} items have no price yet and are not counted.`}
            </p>
          )}
        </>
      )}
    </div>
  );
}
