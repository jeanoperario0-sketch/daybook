import {
  currencyDigits,
  formatMoney,
  formatQuantity,
  lineTotal,
  scaledToDecimal,
  type GroceryItem,
} from '@daybook/core';

/** Currencies offered in the list settings. A list keeps any valid code it already has. */
export const COMMON_CURRENCIES = [
  'USD',
  'EUR',
  'GBP',
  'CAD',
  'AUD',
  'NZD',
  'CHF',
  'JPY',
  'CNY',
  'INR',
  'NGN',
  'GHS',
  'KES',
  'ZAR',
  'PHP',
  'SGD',
  'BRL',
  'MXN',
] as const;

export const money = (minor: number, currency: string) => formatMoney(minor, currency);

/** A money amount as it is typed into a field ("12.50"), or '' for none. */
export const moneyField = (minor: number | null, currency: string) =>
  minor === null ? '' : scaledToDecimal(minor, currencyDigits(currency));

/** "2 kg", "1.5", "12 pcs". */
export const quantityText = (item: Pick<GroceryItem, 'quantityMilli' | 'unit'>) =>
  item.unit
    ? `${formatQuantity(item.quantityMilli)} ${item.unit}`
    : formatQuantity(item.quantityMilli);

export const itemTotal = (item: Pick<GroceryItem, 'quantityMilli' | 'unitPriceMinor'>) =>
  item.unitPriceMinor === null ? null : lineTotal(item.quantityMilli, item.unitPriceMinor);

const dateTime = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
export const formatStamp = (iso: string) => dateTime.format(new Date(iso));
