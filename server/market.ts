export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number; closeTime: number };
export type Ticker = { symbol: string; base: string; price: number; change24h: number; high24h: number; low24h: number; volume24h: number; sector: string; updatedAt: number };
const stablecoins = new Set(['USDC', 'USDT', 'FDUSD', 'TUSD', 'USDP', 'DAI', 'BUSD', 'EUR', 'AEUR', 'USD1', 'PYUSD', 'USDD', 'USTC']);
const leveragedUnderlyings = new Set(['BTC', 'ETH', 'BNB', 'XRP', 'ADA', 'SOL', 'LINK', 'DOT', 'LTC', 'EOS', 'TRX', 'SUSHI', 'UNI', 'XTZ', 'FIL', 'AAVE', 'YFI', 'BCH', 'ATOM', 'DOGE', 'MATIC', 'SXP']);
const sectors: Record<string, string> = { BTC: 'Reserva de valor', ETH: 'Layer 1', SOL: 'Layer 1', BNB: 'Layer 1', ADA: 'Layer 1', AVAX: 'Layer 1', XRP: 'Pagamentos', DOGE: 'Meme', SHIB: 'Meme', LINK: 'Infraestrutura', UNI: 'DeFi', AAVE: 'DeFi', ARB: 'Layer 2', OP: 'Layer 2', SUI: 'Layer 1', NEAR: 'Layer 1', DOT: 'Layer 1', LTC: 'Pagamentos' };
export const intervals = new Set(['1m','5m','15m','30m','1h','3h','4h','6h','12h','1d','3d','5d','1w']);
const cache = new Map<string, { expires: number; data: unknown }>();

export async function cached<T>(key: string, load: () => Promise<T>, ttl = 3000): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.data as T;
  const data = await load();
  cache.set(key, { data, expires: Date.now() + ttl });
  return data;
}

async function binance(path: string): Promise<unknown> {
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try {
      const response = await fetch(host + path, { signal: AbortSignal.timeout(7000) });
      if (response.ok) return await response.json();
    } catch { /* Try the next public market-data host. */ }
  }
  throw new Error('Fontes de mercado indisponíveis');
}

export function parseTickers(input: unknown, now = Date.now()): Ticker[] {
  if (!Array.isArray(input)) throw new Error('Resposta de mercado inválida');
  return input.flatMap((row): Ticker[] => {
    if (!row || typeof row !== 'object') return [];
    const r = row as Record<string, unknown>;
    const symbol = String(r.symbol || '');
    if (!/^[A-Z0-9]{2,20}USDT$/.test(symbol)) return [];
    const base = symbol.slice(0, -4);
    const leveraged = base.match(/^(.+?)(UP|DOWN|BULL|BEAR)$/);
    if (stablecoins.has(base) || (leveraged && leveragedUnderlyings.has(leveraged[1]))) return [];
    const price = Number(r.lastPrice), change24h = Number(r.priceChangePercent), high24h = Number(r.highPrice), low24h = Number(r.lowPrice), volume24h = Number(r.quoteVolume);
    if (![price, change24h, high24h, low24h, volume24h].every(Number.isFinite) || price <= 0 || volume24h < 1_000_000) return [];
    return [{ symbol, base, price, change24h, high24h, low24h, volume24h, sector: sectors[base] || 'Outros', updatedAt: now }];
  }).sort((a,b) => b.volume24h-a.volume24h);
}

export async function getTickers() { return cached('tickers', async () => ({ source: 'Binance Spot', updatedAt: Date.now(), tickers: parseTickers(await binance('/api/v3/ticker/24hr')) })); }

export function parseCandles(input: unknown): Candle[] {
  if (!Array.isArray(input)) throw new Error('Resposta de candles inválida');
  return input.flatMap((row): Candle[] => {
    if (!Array.isArray(row) || row.length < 7) return [];
    const [time, open, high, low, close, volume, closeTime] = row.map(Number);
    return [time, open, high, low, close, volume, closeTime].every(Number.isFinite) && open > 0 && high > 0 && low > 0 && close > 0 && volume >= 0 ? [{ time, open, high, low, close, volume, closeTime }] : [];
  });
}

export function aggregateFiveDays(candles: Candle[]): Candle[] {
  const day = 86_400_000, span = day * 5;
  const groups = new Map<number, Candle>();
  for (const c of [...candles].sort((a,b) => a.time-b.time)) {
    const start = Math.floor(c.time / span) * span;
    const current = groups.get(start);
    if (current) { current.high = Math.max(current.high, c.high); current.low = Math.min(current.low, c.low); current.close = c.close; current.volume += c.volume; }
    else groups.set(start, { ...c, time: start, closeTime: start + span - 1 });
  }
  return [...groups.values()];
}

export async function getCandles(symbol: string, interval: string, limit: number) {
  if (!/^[A-Z0-9]{2,20}USDT$/.test(symbol) || !intervals.has(interval) || !Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error('Parâmetros inválidos');
  return cached(`candles:${symbol}:${interval}:${limit}`, async () => {
    const requested = interval === '5d' ? Math.min(limit * 5 + 4, 1000) : limit;
    const data = parseCandles(await binance(`/api/v3/klines?symbol=${symbol}&interval=${interval === '5d' ? '1d' : interval}&limit=${requested}`));
    const aggregated = interval === '5d' ? aggregateFiveDays(data) : data;
    const complete = interval === '5d' && data.length && data[0].time !== aggregated[0]?.time ? aggregated.slice(1) : aggregated;
    return { symbol, interval, source: 'Binance Spot', candles: complete.slice(-limit), updatedAt: Date.now() };
  });
}
export async function getDepth(symbol: string) {
  if (!/^[A-Z0-9]{2,20}USDT$/.test(symbol)) throw new Error('Parâmetros inválidos');
  return cached(`depth:${symbol}`, async () => ({ symbol, source: 'Binance Spot', data: await binance(`/api/v3/depth?symbol=${symbol}&limit=20`), updatedAt: Date.now() }));
}
export async function getFearAndGreed() {
  return cached('fear', async () => {
    const response = await fetch('https://api.alternative.me/fng/?limit=1', { signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error('Índice indisponível');
    const body = await response.json() as { data?: { value?: string; value_classification?: string; timestamp?: string }[] };
    const item = body.data?.[0];
    if (!item || !Number.isFinite(Number(item.value))) throw new Error('Índice inválido');
    return { value: Number(item.value), classification: item.value_classification, timestamp: Number(item.timestamp) * 1000, source: 'Alternative.me' };
  }, 60_000);
}
