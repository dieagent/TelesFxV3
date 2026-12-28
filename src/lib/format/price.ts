export const GOLD_PRICE_DECIMALS = 2;

export function formatGoldPrice(value: number | null | undefined): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return value.toFixed(GOLD_PRICE_DECIMALS);
}

export function formatGoldPriceOrDash(value: number | null | undefined, dash = "—"): string {
  return formatGoldPrice(value) ?? dash;
}

export function formatSignedGoldChange(value: number | null | undefined): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const formatted = formatGoldPrice(Math.abs(value));
  if (!formatted) return null;
  if (value > 0) return `+${formatted}`;
  if (value < 0) return `-${formatted}`;
  return formatted;
}

export function formatPercent(value: number | null | undefined, digits = 2): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const formatted = Math.abs(value).toFixed(digits);
  if (value > 0) return `+${formatted}%`;
  if (value < 0) return `-${formatted}%`;
  return `${formatted}%`;
}
