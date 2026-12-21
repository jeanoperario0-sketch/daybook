/**
 * Money is stored and added as integers in the currency's minor unit
 * (cents for USD, yen for JPY), never as floating-point amounts.
 * Quantities are integers in thousandths, so 1.5 kg is 1500.
 */

/** An amount in a currency's minor unit (for example cents). Always a safe integer. */
export type MinorUnits = number;

export const QUANTITY_SCALE = 1000;
export const QUANTITY_MAX_MILLI = 100_000 * QUANTITY_SCALE;
export const UNIT_PRICE_MAX_MINOR = 1_000_000_000;
export const BUDGET_MAX_MINOR = 100_000_000_000;

const CURRENCY_PATTERN = /^[A-Z]{3}$/;

export const isCurrencyCode = (value: string): boolean => {
  if (!CURRENCY_PATTERN.test(value)) return false;
  try {
    new Intl.NumberFormat('en', { style: 'currency', currency: value });
    return true;
  } catch {
    return false;
  }
};

/** Digits after the decimal point for a currency: 2 for USD, 0 for JPY, 3 for KWD. */
export const currencyDigits = (currency: string): number =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
    .maximumFractionDigits ?? 2;

const MAX_INPUT_DIGITS = 15;

/**
 * Reads a decimal typed by a person into an integer scaled by 10^digits.
 * Accepts `.` or `,` as the decimal mark and `,`, `.`, spaces or `'` as
 * thousands separators ("1,234.50", "1.234,50", "12,5"). Returns undefined
 * when the text is not a plain non-negative number or has too many decimals.
 */
export const parseScaled = (text: string, digits: number): number | undefined => {
  const value = text.trim().replace(/[\s\u00a0\u202f']/g, '');
  if (!/^[\d.,]+$/.test(value) || !/\d/.test(value)) return undefined;
  const lastMark = Math.max(value.lastIndexOf('.'), value.lastIndexOf(','));
  let whole = value;
  let fraction = '';
  if (lastMark >= 0) {
    const after = value.slice(lastMark + 1);
    const mark = value[lastMark]!;
    const marksOfThatKind = value.split(mark).length - 1;
    // A decimal mark appears once: "1.234.5" uses it to group too, so it is no number at all.
    const isDecimal = after.length > 0 && after.length <= digits && marksOfThatKind === 1;
    if (isDecimal && /^\d+$/.test(after)) {
      whole = value.slice(0, lastMark);
      fraction = after;
    } else if (after.length !== 3) {
      return undefined;
    }
  }
  // Every separator left in the whole part must group exactly three digits,
  // after a first group of one to three digits that does not start with 0
  // ("0.019" is a mistyped price, not nineteen).
  const groups = whole.split(/[.,]/);
  if (
    groups.length > 1 &&
    (groups.slice(1).some((group) => group.length !== 3) || !/^[1-9]\d{0,2}$/.test(groups[0]!))
  ) {
    return undefined;
  }
  const digitsOnly = groups.join('') || '0';
  if (digitsOnly.length + digits > MAX_INPUT_DIGITS) return undefined;
  const scaled = Number(digitsOnly + fraction.padEnd(digits, '0'));
  return Number.isSafeInteger(scaled) ? scaled : undefined;
};

/** Parses an amount typed in the currency's main unit ("12.50") into minor units (1250). */
export const parseMoney = (text: string, currency: string): MinorUnits | undefined =>
  parseScaled(text, currencyDigits(currency));

/** Parses a quantity ("1.5") into thousandths (1500). Zero is refused. */
export const parseQuantity = (text: string): number | undefined => {
  const value = parseScaled(text, 3);
  return value !== undefined && value > 0 && value <= QUANTITY_MAX_MILLI ? value : undefined;
};

/** Writes a scaled integer back as a plain decimal string, without grouping ("1234.5"). */
export const scaledToDecimal = (value: number, digits: number, trimZeros = false): string => {
  const negative = value < 0;
  const text = String(Math.abs(value)).padStart(digits + 1, '0');
  const whole = text.slice(0, text.length - digits);
  let fraction = digits ? text.slice(-digits) : '';
  if (trimZeros) fraction = fraction.replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
};

export const formatQuantity = (milli: number): string => scaledToDecimal(milli, 3, true);

/** Formats minor units as currency for display, for example "$12.50". */
export const formatMoney = (minor: MinorUnits, currency: string, locale?: string): string => {
  const digits = currencyDigits(currency);
  const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency });
  // A decimal string keeps the exact value; Intl accepts it.
  return formatter.format(scaledToDecimal(minor, digits) as unknown as number);
};

/**
 * Price of a line: quantity (thousandths) × unit price (minor units), rounded
 * half up to a whole minor unit. Uses BigInt so large values stay exact.
 */
export const lineTotal = (quantityMilli: number, unitPriceMinor: MinorUnits): MinorUnits =>
  Number(
    (BigInt(quantityMilli) * BigInt(unitPriceMinor) + BigInt(QUANTITY_SCALE / 2)) /
      BigInt(QUANTITY_SCALE),
  );

/** Share of the budget used, in basis points (10000 = 100%). Null without a budget. */
export const budgetUse = (estimated: MinorUnits, budget: MinorUnits | null): number | null => {
  if (budget === null) return null;
  if (budget === 0) return estimated === 0 ? 0 : Number.POSITIVE_INFINITY;
  return Math.round((estimated * 10_000) / budget);
};
