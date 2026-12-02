import type { MarketCandle } from './quant';

export const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
export function deviation(values: number[]) {
  const mean = average(values);
  return Math.sqrt(average(values.map(value => (value - mean) ** 2)));
}
export function ema(values: number[], period: number): number {
  const alpha = 2 / (period + 1);
  return values.slice(1).reduce((previous, value) => value * alpha + previous * (1 - alpha), values[0]);
}
export function rsi(values: number[], period = 14): number {
  const changes = values.slice(-period - 1).slice(1).map((value, index) => value - values[values.length - period - 1 + index]);
  const gains = changes.reduce((sum, value) => sum + Math.max(value, 0), 0);
  const losses = changes.reduce((sum, value) => sum + Math.max(-value, 0), 0);
  if (!gains && !losses) return 50;
  return losses === 0 ? 100 : 100 - 100 / (1 + gains / losses);
}
export function atr(candles: MarketCandle[], period = 14): number {
  const recent = candles.slice(-period - 1);
  return average(recent.slice(1).map((candle, index) => Math.max(candle.high - candle.low, Math.abs(candle.high - recent[index].close), Math.abs(candle.low - recent[index].close))));
}
export function macd(values: number[]) {
  const series = values.map((_, index) => index >= 25 ? ema(values.slice(0, index + 1), 12) - ema(values.slice(0, index + 1), 26) : null).filter((value): value is number => value !== null);
  const line = series.at(-1)!;
  return { line, signal: ema(series, 9) };
}
export function pivotPoints(candles: MarketCandle[]) {
  return candles.slice(2, -2).flatMap((candle, offset) => {
    const index = offset + 2;
    const nearby = [candles[index - 2], candles[index - 1], candles[index + 1], candles[index + 2]];
    const high = nearby.every(other => candle.high > other.high);
    const low = nearby.every(other => candle.low < other.low);
    if (high === low) return [];
    return [{ index, kind: high ? 'HIGH' as const : 'LOW' as const, price: high ? candle.high : candle.low }];
  });
}
