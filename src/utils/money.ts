const SCALE_FACTOR = 10_000;

/**
 * Parses a decimal string or number into exact integer scaled units (10^-4)
 * to avoid IEEE-754 floating-point drift in double-entry balance validation.
 */
export function parseAmountToUnits(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const raw = typeof value === 'number' ? value.toFixed(4) : String(value).trim().replace(/,/g, '');
  if (!raw) return 0;
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) return Number.NaN;

  const sign = match[1] === '-' ? -1 : 1;
  const whole = Number(match[2]);
  const fracPadded = (match[3] || '').padEnd(4, '0').slice(0, 4);
  const frac = Number(fracPadded);
  return sign * (whole * SCALE_FACTOR + frac);
}

export function unitsToNumber(units: number): number {
  return units / SCALE_FACTOR;
}

export function unitsToInputString(units: number, decimalPlaces = 2): string {
  const neg = units < 0;
  const abs = Math.abs(Math.round(units));
  const whole = Math.floor(abs / SCALE_FACTOR);
  const frac = String(abs % SCALE_FACTOR).padStart(4, '0');
  if (decimalPlaces <= 0) {
    return `${neg ? '-' : ''}${whole}`;
  }
  const slicedFrac = frac.slice(0, Math.min(4, decimalPlaces));
  return `${neg ? '-' : ''}${whole}.${slicedFrac}`;
}

export function sumUnits(values: number[]): number {
  let total = 0;
  for (const v of values) {
    total += v;
  }
  return total;
}

export function formatMoneyUnits(
  units: number,
  symbol = 'ر.س',
  decimalPlaces = 2,
): string {
  const num = unitsToNumber(units);
  const formatted = num.toLocaleString('en-US', {
    minimumFractionDigits: decimalPlaces,
    maximumFractionDigits: decimalPlaces,
  });
  return `${formatted} ${symbol}`;
}

export function formatMoneyValue(
  value: string | number | null | undefined,
  symbol = 'ر.س',
  decimalPlaces = 2,
): string {
  const units = parseAmountToUnits(value);
  if (Number.isNaN(units)) return '0.00';
  return formatMoneyUnits(units, symbol, decimalPlaces);
}
