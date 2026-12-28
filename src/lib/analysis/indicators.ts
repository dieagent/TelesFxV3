export function ema(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i += 1) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function rsi(values: number[], period = 14): Array<number | null> {
  const out: Array<number | null> = Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i += 1) {
    const change = values[i] - values[i - 1];
    if (change >= 0) gain += change;
    else loss -= change;
  }
  gain /= period;
  loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < values.length; i += 1) {
    const change = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(change, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-change, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function atr(
  highs: number[],
  lows: number[],
  closes: number[],
  period = 14,
): Array<number | null> {
  const out: Array<number | null> = Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  const ranges: number[] = [highs[0] - lows[0]];
  for (let i = 1; i < closes.length; i += 1) {
    ranges.push(Math.max(highs[i] - lows[i], Math.abs(highs[i] - closes[i - 1]), Math.abs(lows[i] - closes[i - 1])));
  }
  let prev = ranges.slice(1, period + 1).reduce((sum, value) => sum + value, 0) / period;
  out[period] = prev;
  for (let i = period + 1; i < closes.length; i += 1) {
    prev = (prev * (period - 1) + ranges[i]) / period;
    out[i] = prev;
  }
  return out;
}

export function macd(values: number[], fast = 12, slow = 26, signal = 9): {
  macd: Array<number | null>;
  signal: Array<number | null>;
  histogram: Array<number | null>;
} {
  const fastEma = ema(values, fast);
  const slowEma = ema(values, slow);
  const line = values.map((_, index) =>
    fastEma[index] !== null && slowEma[index] !== null ? (fastEma[index] as number) - (slowEma[index] as number) : null,
  );
  const usable = line.map((value) => value ?? 0);
  const signalLineRaw = ema(usable, signal);
  const signalLine = line.map((value, index) => (value === null || index < slow + signal - 2 ? null : signalLineRaw[index]));
  const histogram = line.map((value, index) =>
    value !== null && signalLine[index] !== null ? value - (signalLine[index] as number) : null,
  );
  return { macd: line, signal: signalLine, histogram };
}

export function bollinger(values: number[], period = 20, mult = 2): {
  mid: Array<number | null>;
  upper: Array<number | null>;
  lower: Array<number | null>;
} {
  const mid: Array<number | null> = Array(values.length).fill(null);
  const upper: Array<number | null> = Array(values.length).fill(null);
  const lower: Array<number | null> = Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i += 1) {
    const slice = values.slice(i - period + 1, i + 1);
    const mean = slice.reduce((sum, value) => sum + value, 0) / period;
    const variance = slice.reduce((sum, value) => sum + (value - mean) ** 2, 0) / period;
    const sd = Math.sqrt(variance);
    mid[i] = mean;
    upper[i] = mean + mult * sd;
    lower[i] = mean - mult * sd;
  }
  return { mid, upper, lower };
}

export function adx(
  highs: number[],
  lows: number[],
  closes: number[],
  period = 14,
): Array<number | null> {
  const out: Array<number | null> = Array(closes.length).fill(null);
  if (closes.length <= period * 2) return out;
  const plusDM: number[] = [0];
  const minusDM: number[] = [0];
  const tr: number[] = [highs[0] - lows[0]];
  for (let i = 1; i < closes.length; i += 1) {
    const up = highs[i] - highs[i - 1];
    const down = lows[i - 1] - lows[i];
    plusDM.push(up > down && up > 0 ? up : 0);
    minusDM.push(down > up && down > 0 ? down : 0);
    tr.push(Math.max(highs[i] - lows[i], Math.abs(highs[i] - closes[i - 1]), Math.abs(lows[i] - closes[i - 1])));
  }
  let atrSmooth = tr.slice(1, period + 1).reduce((sum, value) => sum + value, 0);
  let plusSmooth = plusDM.slice(1, period + 1).reduce((sum, value) => sum + value, 0);
  let minusSmooth = minusDM.slice(1, period + 1).reduce((sum, value) => sum + value, 0);
  const dx: number[] = [];
  for (let i = period; i < closes.length; i += 1) {
    if (i > period) {
      atrSmooth = atrSmooth - atrSmooth / period + tr[i];
      plusSmooth = plusSmooth - plusSmooth / period + plusDM[i];
      minusSmooth = minusSmooth - minusSmooth / period + minusDM[i];
    }
    const plusDI = atrSmooth === 0 ? 0 : (100 * plusSmooth) / atrSmooth;
    const minusDI = atrSmooth === 0 ? 0 : (100 * minusSmooth) / atrSmooth;
    const denom = plusDI + minusDI;
    dx.push(denom === 0 ? 0 : (100 * Math.abs(plusDI - minusDI)) / denom);
    if (dx.length === period) {
      out[i] = dx.reduce((sum, value) => sum + value, 0) / period;
    } else if (dx.length > period) {
      const prev = out[i - 1] ?? 0;
      out[i] = (prev * (period - 1) + dx[dx.length - 1]) / period;
    }
  }
  return out;
}

export function lastNumber(values: Array<number | null>): number | null {
  for (let i = values.length - 1; i >= 0; i -= 1) {
    if (values[i] !== null) return values[i];
  }
  return null;
}
