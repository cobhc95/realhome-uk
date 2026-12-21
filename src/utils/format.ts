export function fmtGBP(value: number, showSign = false): string {
  const abs = Math.round(Math.abs(value));
  if (abs === 0) return '£0';
  const formatted = new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    maximumFractionDigits: 0,
  }).format(abs);
  if (value < 0) return `-${formatted}`;
  if (showSign && value > 0) return `+${formatted}`;
  return formatted;
}

export function fmtCompactGBP(value: number, showSign = false): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : showSign && value > 0 ? '+' : '';
  if (abs >= 1_000_000) return `${sign}£${(abs / 1_000_000).toFixed(2)}m`;
  if (abs >= 1_000) return `${sign}£${Math.round(abs / 1_000)}k`;
  return `${sign}£${Math.round(abs)}`;
}

export function fmtPct(value: number, decimals = 1, showSign = false): string {
  const sign = showSign && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(decimals)}%`;
}

export function deflate(nominalValue: number, deflator: number, showReal: boolean): number {
  return showReal ? nominalValue / deflator : nominalValue;
}
